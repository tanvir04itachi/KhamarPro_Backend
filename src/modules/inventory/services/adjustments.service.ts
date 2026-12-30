import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, toDecimal, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { type Purpose } from '../domain/costing';
import { farmsOf } from '../domain/farms-of';
import {
  type AdjustmentResponse,
  type CreateAdjustmentDto,
  type ListAdjustmentsQuery,
} from '../dto/adjustment.dto';
import {
  type AdjustmentData,
  type AdjustmentRow,
  AdjustmentsRepository,
  type Decision,
} from '../repositories/adjustments.repository';
import { ItemsRepository } from '../repositories/items.repository';
import { StockRepository } from '../repositories/stock.repository';
import { StockAccountsService } from './stock-accounts.service';

export const adjustmentView = (a: AdjustmentRow): AdjustmentResponse => ({
  id: a.id,
  ...a.data,
  itemName: a.itemName,
  unit: a.unit,
  status: a.status,
  createdBy: a.createdBy,
  decidedBy: a.decidedBy,
  decidedAt: a.decidedAt?.toISOString() ?? null,
  decisionNote: a.decisionNote,
  version: a.version,
  createdAt: a.createdAt.toISOString(),
});

/** Spoilage, theft and corrected counts (FR-INV-06; wireframes M-49, W-27). The owner approves them. */
@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly adjustments: AdjustmentsRepository,
    private readonly items: ItemsRepository,
    private readonly stock: StockRepository,
    private readonly accounts: StockAccountsService,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListAdjustmentsQuery): Promise<Page<AdjustmentResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), status: query.status };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.adjustments.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (a) => ({ key: a.createdAt.toISOString(), id: a.id }));
    return { ...page, items: page.items.map(adjustmentView) };
  }

  /** Who may approve adjustments does not wait for themselves. */
  async create(ctx: RequestContext, dto: CreateAdjustmentDto): Promise<AdjustmentResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data: AdjustmentData = {
      farmId: dto.farmId.toLowerCase(),
      itemId: dto.itemId.toLowerCase(),
      qty: toFixedString(dto.qty, 3),
      reason: dto.reason,
      note: dto.note.trim(),
    };
    assertCanSeePlace(ctx.farmAccess, { farmId: data.farmId, unitId: null });
    const qty = toDecimal(data.qty);
    if (qty.isZero()) throw this.invalid('qty', 'zero');
    if (qty.greaterThan(0) && (data.reason === 'SPOILAGE' || data.reason === 'THEFT')) {
      throw this.invalid('qty', 'mustBeNegative');
    }
    const decision: Decision | null = ctx.capabilities.has('stock.approve_adjustment')
      ? { status: 'APPROVED', decidedBy: ctx.userId, decidedAt: now, decisionNote: null }
      : null;
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.adjustments.find(tx, tenantId, id);
        if (existing) {
          if (!sameContent(existing.data, data)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return adjustmentView(existing);
        }
        if (!(await this.farms.liveFarmIds(tx, tenantId, [data.farmId])).has(data.farmId)) {
          throw new DomainError('NOT_FOUND');
        }
        if (!(await this.items.find(tx, tenantId, data.itemId))) throw this.invalid('itemId', 'notFound');
        const saved = await this.adjustments.create(tx, {
          id,
          tenantId,
          createdBy: ctx.userId,
          createdAt: now,
          data,
          decision,
        });
        if (decision) await this.apply(tx, ctx, tenantId, saved, now);
        return adjustmentView(saved);
      }),
    );
  }

  /** The same decision again changes nothing, so a retry is safe. */
  async decide(
    ctx: RequestContext,
    id: string,
    status: Decision['status'],
    note: string | null,
  ): Promise<AdjustmentResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.adjustments.lock(tx, tenantId, id);
      const adjustment = await this.adjustments.find(tx, tenantId, id);
      assertCanSeePlace(ctx.farmAccess, adjustment && { farmId: adjustment.data.farmId, unitId: null });
      if (!adjustment) throw new DomainError('NOT_FOUND');
      if (adjustment.status === status) return adjustmentView(adjustment);
      if (adjustment.status !== 'PENDING') {
        throw new DomainError('VALIDATION_FAILED', [
          { field: 'status', issue: 'alreadyDecided', status: adjustment.status },
        ]);
      }
      const decided = await this.adjustments.decide(tx, id, {
        status,
        decidedBy: ctx.userId,
        decidedAt: now,
        decisionNote: note,
      });
      if (status === 'APPROVED') await this.apply(tx, ctx, tenantId, decided, now);
      return adjustmentView(decided);
    });
  }

  /** Counts from the day it was written down. What was found becomes a lot at the average cost. */
  private async apply(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    { id, data, createdAt }: AdjustmentRow,
    now: Date,
  ): Promise<void> {
    const { farmId, itemId } = data;
    const purpose: Purpose = {
      type: 'ADJUST',
      refType: 'ADJUSTMENT',
      refId: id,
      batchId: null,
      movedOn: dhakaDate(createdAt).toString(),
      reason: data.note,
    };
    const where = { tenantId, farmId, itemIds: [itemId], createdBy: ctx.userId, createdAt: now };
    await this.accounts.change(tx, where, async (accounts) => {
      const account = accounts.get(itemId);
      if (!account) throw new Error('The stock of an item was not opened');
      const qty = toDecimal(data.qty);
      if (qty.isNegative()) {
        const { available } = account;
        const gone = qty.negated();
        if (gone.greaterThan(toDecimal(available))) {
          throw new DomainError('INSUFFICIENT_STOCK', [
            { field: 'qty', issue: 'notEnough', itemId, available },
          ]);
        }
        account.consume(purpose, toFixedString(gone, 3));
        return;
      }
      const unitCost = account.balance().avgCost;
      const lot = { id: uuid7(now.getTime()), qty: data.qty, unitCost };
      await this.stock.addLot(tx, {
        ...lot,
        tenantId,
        farmId,
        itemId,
        purchaseLineId: null,
        expiryDate: null,
        receivedOn: purpose.movedOn,
        createdAt: now,
      });
      const value = toFixedString(qty.times(toDecimal(unitCost)), 2);
      account.receive(purpose, { ...lot, value });
    });
  }

  private invalid(field: string, issue: string): DomainError {
    return new DomainError('VALIDATION_FAILED', [{ field, issue }]);
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
