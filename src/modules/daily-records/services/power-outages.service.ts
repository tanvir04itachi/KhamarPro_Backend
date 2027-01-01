import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, canSeeUnit, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaStartOfDayUtc, LocalDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, writtenOn } from '../../batches';
import { FarmDirectoryService } from '../../farms';
import { type FeedChange, type FeedRange } from '../../sync';
import {
  assertMayEdit,
  assertTimes,
  fuelShares,
  type OutageData,
  outageDays,
  outageMinutes,
} from '../domain/power-outage.rules';
import {
  type CreatePowerOutageDto,
  type ListPowerOutagesQuery,
  OutageBatchResponse,
  type OutagePeriodQuery,
  PowerOutageResponse,
  PowerOutageSummaryResponse,
  type UpdatePowerOutageDto,
} from '../dto/power-outage.dto';
import { DailyRecordsRepository } from '../repositories/daily-records.repository';
import {
  type OutageFilter,
  type OutageRow,
  PowerOutagesRepository,
} from '../repositories/power-outages.repository';
import { person } from './daily-record.view';

const money = (value: string | null): string | null => value && toFixedString(value, 2);

/** Applies the fields of a request: left out = keep, null = clear. */
function withFields(base: OutageData, dto: UpdatePowerOutageDto): OutageData {
  return {
    startAt: dto.startAt !== undefined ? new Date(dto.startAt) : base.startAt,
    endAt: dto.endAt === undefined ? base.endAt : dto.endAt === null ? null : new Date(dto.endAt),
    generatorMinutes: dto.generatorMinutes ?? base.generatorMinutes,
    fuelLitres: dto.fuelLitres !== undefined ? money(dto.fuelLitres) : base.fuelLitres,
    fuelCost: dto.fuelCost !== undefined ? money(dto.fuelCost) : base.fuelCost,
  };
}

/** Power cuts, generator time and fuel of a farm (FR-DLY-13; wireframes M-123, W-70). */
@Injectable()
export class PowerOutagesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly outages: PowerOutagesRepository,
    private readonly records: DailyRecordsRepository,
    private readonly farms: FarmDirectoryService,
    private readonly ledger: BatchLedgerService,
    private readonly outbox: OutboxService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Newest first. */
  async list(
    ctx: RequestContext,
    farmId: string,
    query: ListPowerOutagesQuery,
  ): Promise<Page<PowerOutageResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const filter = await this.filter(tx, tenantId, farmId, query);
      const rows = await this.outages.page(tx, filter, limit, after);
      const page = toPage(rows, limit, (o) => ({ key: o.data.startAt.toISOString(), id: o.id }));
      return { ...page, items: await this.views(tx, ctx, tenantId, farmId, page.items) };
    });
  }

  /** The totals above the list of W-70. */
  async summary(
    ctx: RequestContext,
    farmId: string,
    query: OutagePeriodQuery,
  ): Promise<PowerOutageSummaryResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const filter = await this.filter(tx, tenantId, farmId, query);
      const totals = await this.outages.totals(tx, filter);
      const times = await this.outages.times(tx, filter);
      const durationMinutes = times.reduce((n, t) => n + outageMinutes(t, now), 0);
      return Object.assign(new PowerOutageSummaryResponse(), totals, { durationMinutes });
    });
  }

  async get(ctx: RequestContext, outageId: string): Promise<PowerOutageResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const outage = await this.outages.find(tx, tenantId, outageId);
      if (!outage) throw new DomainError('NOT_FOUND');
      assertCanSeePlace(ctx.farmAccess, { farmId: outage.farmId, unitId: null });
      return this.view(tx, ctx, tenantId, outage);
    });
  }

  /** For the change feed. */
  async changes(tx: TxClient, ctx: RequestContext, range: FeedRange): Promise<FeedChange[]> {
    const farmIds = ctx.farmAccess.all ? null : [...ctx.farmAccess.farms.keys()];
    const rows = await this.outages.changes(tx, range, farmIds);
    const views = new Map<string, PowerOutageResponse>();
    for (const farmId of new Set(rows.map((r) => r.outage.farmId))) {
      const ofFarm = rows.flatMap((r) => (r.outage.farmId === farmId ? [r.outage] : []));
      for (const v of await this.views(tx, ctx, range.tenantId, farmId, ofFarm)) views.set(v.id, v);
    }
    return rows.map(({ seq, outage }) => ({
      id: outage.id,
      seq,
      version: outage.version,
      row: views.get(outage.id) ?? null,
    }));
  }

  async create(ctx: RequestContext, farmId: string, dto: CreatePowerOutageDto): Promise<PowerOutageResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const startAt = new Date(dto.startAt);
    const data = withFields(
      { startAt, endAt: null, generatorMinutes: 0, fuelLitres: null, fuelCost: null },
      dto,
    );
    assertTimes(data, now);
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        // The farm lock keeps two people from recording the same outage at the same time.
        if (!(await this.farms.lockFarm(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
        const existing = await this.outages.find(tx, tenantId, id);
        if (existing) {
          if (existing.farmId !== farmId || !sameContent(existing.data, data)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return this.view(tx, ctx, tenantId, existing);
        }
        await this.assertFree(tx, tenantId, farmId, id, data);
        const row = { id, tenantId, farmId, createdBy: ctx.userId, createdAt: now, data };
        const outage = await this.outages.create(tx, row);
        if (data.fuelCost !== null) await this.shareFuel(tx, tenantId, id);
        return this.view(tx, ctx, tenantId, outage);
      }),
    );
  }

  /** Sets the end, or corrects the record. No farm is in the path, so the guard cannot check it. */
  async update(
    ctx: RequestContext,
    outageId: string,
    dto: UpdatePowerOutageDto,
    version: number,
  ): Promise<PowerOutageResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const seen = await this.outages.find(tx, tenantId, outageId);
      assertCanSeePlace(ctx.farmAccess, seen && { farmId: seen.farmId, unitId: null });
      if (!seen || !(await this.farms.lockFarm(tx, tenantId, seen.farmId))) {
        throw new DomainError('NOT_FOUND');
      }
      // Read again under the lock.
      const outage = (await this.outages.find(tx, tenantId, outageId)) ?? seen;
      if (outage.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: outage.version },
        ]);
      }
      const editor = { userId: ctx.userId, mayEditPast: ctx.capabilities.has('daily.update_past') };
      const editedAt = dto.clientEditedAt === undefined ? null : new Date(dto.clientEditedAt);
      assertMayEdit({ ...outage, endAt: outage.data.endAt }, editor, writtenOn(editedAt, now));
      const data = withFields(outage.data, dto);
      if (sameContent(outage.data, data)) return this.view(tx, ctx, tenantId, outage);
      assertTimes(data, now);
      await this.assertFree(tx, tenantId, outage.farmId, outageId, data);
      const updated = await this.outages.update(tx, outageId, data);
      if (data.fuelCost !== null || outage.data.fuelCost !== null) {
        await this.shareFuel(tx, tenantId, outageId);
      }
      return this.view(tx, ctx, tenantId, updated);
    });
  }

  /** Has the fuel brought into the costs of the batches after the transaction. */
  private async shareFuel(tx: TxClient, tenantId: string, outageId: string): Promise<void> {
    const jobId = `expense:outage:${outageId}`;
    await this.outbox.enqueue(tx, 'expense-allocation', { kind: 'OUTAGE', tenantId, outageId }, { jobId });
  }

  /** Two records of the same time would count its minutes and its fuel twice. */
  private async assertFree(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    id: string,
    data: OutageData,
  ): Promise<void> {
    const other = await this.outages.overlapping(tx, tenantId, farmId, { ...data, id });
    if (other) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'startAt', issue: 'overlapsOutage', outageId: other },
      ]);
    }
  }

  private async filter(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    query: OutagePeriodQuery,
  ): Promise<OutageFilter> {
    if (!(await this.farms.liveFarmIds(tx, tenantId, [farmId])).has(farmId)) {
      throw new DomainError('NOT_FOUND');
    }
    return {
      tenantId,
      farmId,
      from: query.from ? dhakaStartOfDayUtc(LocalDate.parse(query.from)) : null,
      before: query.to ? dhakaStartOfDayUtc(LocalDate.parse(query.to).addDays(1)) : null,
    };
  }

  private async view(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    outage: OutageRow,
  ): Promise<PowerOutageResponse> {
    const [view] = await this.views(tx, ctx, tenantId, outage.farmId, [outage]);
    if (!view) throw new DomainError('NOT_FOUND');
    return view;
  }

  /** Outages of one farm with their batches; a member limited to some units sees only those batches. */
  private async views(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    farmId: string,
    outages: readonly OutageRow[],
  ): Promise<PowerOutageResponse[]> {
    const now = this.clock.now();
    const days = outages.map((o) => outageDays(o.data, now));
    const [first] = days;
    if (!first) return [];
    const from = days.reduce((min, d) => (d.from.isBefore(min) ? d.from : min), first.from);
    const to = days.reduce((max, d) => (d.to.isAfter(max) ? d.to : max), first.to);
    const batches = await this.ledger.onFarm(tx, tenantId, farmId, from, to);
    const names = await this.records.names(
      tx,
      outages.map((o) => o.createdBy),
    );
    return outages.map(({ data, ...o }) =>
      Object.assign(new PowerOutageResponse(), {
        id: o.id,
        farmId: o.farmId,
        startAt: data.startAt.toISOString(),
        endAt: data.endAt?.toISOString() ?? null,
        durationMinutes: outageMinutes(data, now),
        generatorMinutes: data.generatorMinutes,
        fuelLitres: data.fuelLitres,
        fuelCost: data.fuelCost,
        batches: fuelShares(data, batches, now)
          .filter(({ batch }) => canSeeUnit(ctx.farmAccess, farmId, batch.unitId))
          .map(({ batch, amount }) =>
            Object.assign(new OutageBatchResponse(), {
              batchId: batch.id,
              code: batch.code,
              name: batch.name,
              fuelCost: amount,
            }),
          ),
        recordedBy: person(o.createdBy, names),
        version: o.version,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      }),
    );
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
