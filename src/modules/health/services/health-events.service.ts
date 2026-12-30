import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchRow, writtenAt } from '../../batches';
import { CatalogService } from '../../catalog';
import { MedicineStockService, type StockItem, type TakenGoods } from '../../inventory';
import { assertCompletes, assertGoodsFit } from '../domain/health-event.rules';
import { type Withdrawal, withdrawalOf } from '../domain/withdrawal.rules';
import {
  type CreateHealthEventDto,
  HealthEventDetailResponse,
  type HealthEventResponse,
  type ListHealthEventsQuery,
} from '../dto/health-event.dto';
import {
  type HealthEventData,
  type HealthEventRow,
  HealthEventsRepository,
} from '../repositories/health-events.repository';
import { ScheduleTasksRepository } from '../repositories/schedule-tasks.repository';
import { SchedulePlanService } from './schedule-plan.service';
import { assertOpenTask } from './schedule-tasks.service';

const invalid = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

/** Vaccinations and treatments that were given (FR-HLT-04; wireframes M-56, M-58). */
@Injectable()
export class HealthEventsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly events: HealthEventsRepository,
    private readonly tasks: ScheduleTasksRepository,
    private readonly plan: SchedulePlanService,
    private readonly ledger: BatchLedgerService,
    private readonly catalog: CatalogService,
    private readonly medicine: MedicineStockService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    ctx: RequestContext,
    batchId: string,
    query: ListHealthEventsQuery,
  ): Promise<Page<HealthEventDetailResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.ledger.find(tx, tenantId, batchId);
      const rows = await this.events.page(tx, { tenantId, batchId, type: query.type }, limit, after);
      const page = toPage(rows, limit, (e) => ({ key: e.data.eventDate, id: e.id }));
      return { ...page, items: await this.views(tx, tenantId, page.items) };
    });
  }

  async get(ctx: RequestContext, eventId: string): Promise<HealthEventDetailResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.visible(tx, ctx, tenantId, eventId);
      return this.view(tx, tenantId, eventId);
    });
  }

  /** For the sync: whether a record has arrived. */
  async exists(ctx: RequestContext, eventId: string): Promise<boolean> {
    const tenantId = this.tenant(ctx);
    return this.db.run(
      toDbContext(ctx),
      async (tx) => (await this.events.find(tx, tenantId, eventId)) !== null,
    );
  }

  /**
   * Writes down what was given, takes it out of the stock at the expense of the batch, and finishes the
   * task, all or nothing. Lock order: batch, stock, figures.
   */
  async create(
    ctx: RequestContext,
    batchId: string,
    dto: CreateHealthEventDto,
  ): Promise<HealthEventDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const taskId = dto.scheduleTaskId?.toLowerCase() ?? null;
    const wanted = toData(dto);
    assertComplete(dto, wanted);
    const product = wanted.productId ? await this.catalog.product(wanted.productId) : null;
    if (wanted.productId) {
      if (!product) throw invalid('productId', 'notFound');
      assertGoodsFit(dto.type, product.type, 'productId');
    }
    const clientCreatedAt = dto.clientCreatedAt === undefined ? null : new Date(dto.clientCreatedAt);
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const batch = await this.ledger.lock(tx, tenantId, batchId);
        const existing = await this.events.find(tx, tenantId, id);
        if (existing) {
          if (existing.batchId !== batchId || !sameRecord(existing, wanted, taskId)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return this.view(tx, tenantId, id);
        }
        this.ledger.assertRecordable(batch, now);
        const day = { date: dto.eventDate, field: 'eventDate', clientCreatedAt };
        await this.ledger.assertDay(tx, ctx, tenantId, batch, day, now);
        if (taskId) await this.assertTask(tx, tenantId, batchId, taskId, dto);
        const administeredBy = wanted.administeredBy ?? ctx.userId;
        if (administeredBy !== ctx.userId && !(await this.events.isMember(tx, tenantId, administeredBy))) {
          throw invalid('administeredBy', 'notFound');
        }
        const goods = await this.takeGoods(tx, tenantId, batch, id, wanted, dto, ctx.userId, now);
        const withdrawal = withdrawalOf({
          eventDate: wanted.eventDate,
          durationDays: wanted.durationDays,
          category: goods?.category ?? product?.type ?? null,
          labelDays: goods?.withdrawalDays ?? null,
          product: goods?.product ?? product,
        });
        const productName = wanted.productName ?? goods?.name ?? product?.name;
        if (productName === undefined) throw invalid('productName', 'required');
        await this.events.create(tx, {
          id,
          tenantId,
          batchId,
          data: {
            ...wanted,
            ...withdrawal,
            administeredBy,
            productId: wanted.productId ?? goods?.productId ?? null,
            productName,
            batchNo: wanted.batchNo ?? goods?.batchNo ?? null,
            expiryDate: wanted.expiryDate ?? goods?.expiryDate ?? null,
            negativeStockReason: goods?.short ? (dto.negativeStockOverride?.reason ?? null) : null,
          },
          clientCreatedAt,
          createdBy: ctx.userId,
          createdAt: now,
        });
        if (taskId) {
          await this.tasks.finish(tx, taskId, {
            status: 'DONE',
            doneAt: writtenAt(clientCreatedAt, now),
            doneBy: ctx.userId,
            healthEventId: id,
          });
          await this.plan.extend(tx, tenantId, batch, now);
        }
        if (goods || withdrawal.withdrawalVerified) await this.ledger.settle(tx, tenantId, batch);
        return this.view(tx, tenantId, id);
      }),
    );
  }

  /** A wrong record: what it took goes back to the stock and its task is open again. The record stays. */
  async cancel(ctx: RequestContext, eventId: string, reason: string): Promise<HealthEventDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { batchId } = await this.visible(tx, ctx, tenantId, eventId);
      const batch = await this.ledger.lock(tx, tenantId, batchId);
      const event = await this.visible(tx, ctx, tenantId, eventId);
      if (event.cancelledAt) return this.view(tx, tenantId, eventId);
      this.ledger.assertRecordable(batch, now);
      const { itemId, eventDate, withdrawalVerified } = event.data;
      if (itemId) {
        const { farmId } = batch;
        const use = { tenantId, farmId, batchId, eventId, eventDate, itemId, userId: ctx.userId, now };
        await this.medicine.giveBack(tx, use);
      }
      if (event.scheduleTaskId) await this.tasks.reopen(tx, event.scheduleTaskId);
      await this.events.cancel(tx, eventId, {
        cancelledAt: now,
        cancelledBy: ctx.userId,
        cancelReason: reason,
      });
      if (itemId || withdrawalVerified) await this.ledger.settle(tx, tenantId, batch);
      return this.view(tx, tenantId, eventId);
    });
  }

  private async assertTask(
    tx: TxClient,
    tenantId: string,
    batchId: string,
    taskId: string,
    dto: CreateHealthEventDto,
  ): Promise<void> {
    const task = await this.tasks.find(tx, tenantId, taskId);
    if (task?.batchId !== batchId) throw invalid('scheduleTaskId', 'notFound');
    assertCompletes(task.kind, dto.type, 'scheduleTaskId');
    assertOpenTask(task, 'scheduleTaskId');
  }

  /** Null: it did not come out of the stock. */
  private async takeGoods(
    tx: TxClient,
    tenantId: string,
    batch: BatchRow,
    eventId: string,
    wanted: Wanted,
    dto: CreateHealthEventDto,
    userId: string,
    now: Date,
  ): Promise<(StockItem & TakenGoods) | null> {
    const { itemId, qty, qtyUnit, lotId, eventDate } = wanted;
    if (!itemId || !qty || !qtyUnit) return null;
    const item = await this.medicine.item(tx, tenantId, itemId);
    if (!item) throw invalid('itemId', 'notFound');
    assertGoodsFit(dto.type, item.category, 'itemId');
    if (wanted.productId && item.productId && wanted.productId !== item.productId) {
      throw invalid('productId', 'otherThanItem');
    }
    const used = await this.medicine.use(tx, {
      tenantId,
      farmId: batch.farmId,
      batchId: batch.id,
      eventId,
      eventDate,
      itemId,
      userId,
      now,
      qty,
      qtyUnit,
      lotId,
      override: dto.negativeStockOverride?.reason ?? null,
    });
    return { ...item, ...used };
  }

  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    eventId: string,
  ): Promise<HealthEventRow> {
    const event = await this.events.find(tx, tenantId, eventId);
    if (!event) throw new DomainError('NOT_FOUND');
    assertCanSeePlace(ctx.farmAccess, await this.ledger.find(tx, tenantId, event.batchId));
    return event;
  }

  private async view(tx: TxClient, tenantId: string, eventId: string): Promise<HealthEventDetailResponse> {
    const event = await this.events.find(tx, tenantId, eventId);
    const view = event && (await this.views(tx, tenantId, [event]))[0];
    if (!view) throw new DomainError('NOT_FOUND');
    return view;
  }

  private async views(
    tx: TxClient,
    tenantId: string,
    events: readonly HealthEventRow[],
  ): Promise<HealthEventDetailResponse[]> {
    const fromStock = events.filter((e) => e.data.itemId !== null).map((e) => e.id);
    const costs = await this.medicine.costsOf(tx, tenantId, fromStock);
    return events.map((e) => {
      const { eventDate, expiryDate, itemId } = e.data;
      const taken = costs.get(e.id);
      // A class instance: @FinanceField() is read from the class.
      return Object.assign(new HealthEventDetailResponse(), healthEventView(e), {
        scheduleTaskId: e.scheduleTaskId,
        administeredByName: e.administeredByName,
        expired: expiryDate !== null && expiryDate < eventDate,
        negativeStock: taken?.short ?? false,
        cost: itemId === null ? null : (taken?.cost ?? '0.00'),
      });
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

/** What was sent; the rest is filled in from the item, its lot and the sender. */
type Wanted = Omit<
  HealthEventData,
  'productName' | 'administeredBy' | 'negativeStockReason' | keyof Withdrawal
> & {
  readonly productName: string | null;
  readonly administeredBy: string | null;
};

function toData(dto: CreateHealthEventDto): Wanted {
  return {
    type: dto.type,
    eventDate: dto.eventDate,
    productId: dto.productId?.toLowerCase() ?? null,
    itemId: dto.itemId?.toLowerCase() ?? null,
    lotId: dto.lotId?.toLowerCase() ?? null,
    productName: dto.productName ?? null,
    batchNo: dto.batchNo ?? null,
    expiryDate: dto.expiryDate ?? null,
    dose: dto.dose ? toFixedString(dto.dose, 3) : null,
    doseUnit: dto.doseUnit ?? null,
    route: dto.route ?? null,
    qty: dto.qty ? toFixedString(dto.qty, 3) : null,
    qtyUnit: dto.qtyUnit ?? null,
    durationDays: dto.durationDays ?? null,
    administeredBy: dto.administeredBy?.toLowerCase() ?? null,
    notes: dto.notes ?? null,
  };
}

/** Fields that need or exclude one another. */
function assertComplete(dto: CreateHealthEventDto, w: Wanted): void {
  if (!w.itemId && !w.productId && !w.productName) throw invalid('productName', 'required');
  if (w.itemId && !w.qty) throw invalid('qty', 'required');
  if ((w.qty === null) !== (w.qtyUnit === null)) throw invalid(w.qty ? 'qtyUnit' : 'qty', 'required');
  if ((w.dose === null) !== (w.doseUnit === null)) throw invalid(w.dose ? 'doseUnit' : 'dose', 'required');
  if (w.lotId && !w.itemId) throw invalid('lotId', 'needsItem');
  if (w.lotId && w.batchNo) throw invalid('batchNo', 'fromLot');
  if (w.lotId && w.expiryDate) throw invalid('expiryDate', 'fromLot');
  if (dto.type === 'VACCINATION' && w.durationDays !== null)
    throw invalid('durationDays', 'notForVaccination');
}

/** The same record sent again. What the server filled in was not sent, so it is not compared. */
function sameRecord(existing: HealthEventRow, wanted: Wanted, taskId: string | null): boolean {
  const sent = Object.entries(wanted).filter(([, value]) => value !== null);
  const saved = Object.fromEntries(sent.map(([k]) => [k, existing.data[k as keyof HealthEventData]]));
  // The task of a cancelled record is free again.
  const sameTask = taskId === null || existing.cancelledAt !== null || existing.scheduleTaskId === taskId;
  return sameTask && sameContent(saved, Object.fromEntries(sent));
}

export function healthEventView(e: HealthEventRow): HealthEventResponse {
  return {
    id: e.id,
    batchId: e.batchId,
    ...e.data,
    cancelledAt: e.cancelledAt?.toISOString() ?? null,
    cancelledBy: e.cancelledBy,
    cancelReason: e.cancelReason,
    version: e.version,
    createdBy: e.createdBy,
    createdAt: e.createdAt.toISOString(),
  };
}
