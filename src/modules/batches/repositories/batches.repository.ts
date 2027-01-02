import { Injectable } from '@nestjs/common';
import {
  type BatchStatus,
  type CultureMode,
  type FundingType,
  Prisma,
  type SpeciesGroup,
} from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type TemplateSnapshot } from '../../catalog';
import { type FeedRange, inFeedRange } from '../../sync';
import { dhakaDate, dhakaStartOfDayUtc, LocalDate } from '../../../shared/money';
import { type BatchPresence } from '../domain/batch-presence';
import { type BatchScope, inBatchScope } from '../domain/batch-scope';
import { SOLD_ANIMALS } from './batch-kpi.repository';

export interface ExtraCost {
  readonly category: string;
  readonly amount: string;
}

/** What a member enters for a batch, with decimals as fixed-scale strings and dates as YYYY-MM-DD. */
export interface BatchData {
  readonly name: string | null;
  readonly breedId: string | null;
  readonly startDate: string;
  readonly initialQty: number;
  readonly initialAvgWeightKg: string | null;
  readonly unitCost: string;
  readonly extraCosts: readonly ExtraCost[];
  readonly sourceSupplierId: string | null;
  readonly supplierBatchRef: string | null;
  readonly notes: string | null;
}

export interface BatchRow {
  readonly id: string;
  readonly farmId: string;
  readonly unitId: string;
  readonly speciesId: string;
  readonly speciesGroup: SpeciesGroup;
  readonly code: string;
  readonly status: BatchStatus;
  readonly cultureMode: CultureMode;
  readonly fundingType: FundingType;
  readonly dealerLinkId: string | null;
  readonly template: TemplateSnapshot | null;
  readonly data: BatchData;
  readonly closedAt: Date | null;
  readonly closeGraceUntil: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt: Date | null;
}

const WITH_GROUP = { species: { select: { group: true } } } satisfies Prisma.BatchInclude;
type BatchRecord = Prisma.BatchGetPayload<{ include: typeof WITH_GROUP }>;

/** A DATE column holds midnight UTC of the calendar day. */
const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

const toBatch = (b: BatchRecord): BatchRow => ({
  id: b.id,
  farmId: b.farmId,
  unitId: b.unitId,
  speciesId: b.speciesId,
  speciesGroup: b.species.group,
  code: b.code,
  status: b.status,
  cultureMode: b.cultureMode,
  fundingType: b.fundingType,
  dealerLinkId: b.dealerLinkId,
  // Written only by this repository, from the catalog.
  template: b.templateSnapshot as unknown as TemplateSnapshot | null,
  data: {
    name: b.name,
    breedId: b.breedId,
    startDate: b.startDate.toISOString().slice(0, 10),
    initialQty: b.initialQty,
    initialAvgWeightKg: b.initialAvgWeightKg?.toFixed(3) ?? null,
    unitCost: b.unitCost.toFixed(2),
    extraCosts: b.extraCosts as unknown as ExtraCost[],
    sourceSupplierId: b.sourceSupplierId,
    supplierBatchRef: b.supplierBatchRef,
    notes: b.notes,
  },
  closedAt: b.closedAt,
  closeGraceUntil: b.closeGraceUntil,
  version: b.version,
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
  deletedAt: b.deletedAt,
});

const toColumns = (d: BatchData) => ({
  ...d,
  startDate: toColumn(d.startDate),
  extraCosts: d.extraCosts as unknown as Prisma.InputJsonValue,
});

/** batch access (FR-BAT-01..07). Runs in the caller's RLS context. */
@Injectable()
export class BatchesRepository {
  /** Any batch of the tenant with this id, deleted ones included (client-id replays). */
  async findAny(db: TxClient, tenantId: string, id: string): Promise<BatchRow | null> {
    const b = await db.batch.findFirst({ where: { tenantId, id }, include: WITH_GROUP });
    return b ? toBatch(b) : null;
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<BatchRow | null> {
    const b = await this.findAny(db, tenantId, id);
    return b?.deletedAt ? null : b;
  }

  /**
   * The live batch, locked: every change to its population goes through this lock. Rows that only name the
   * batch can still be added: a purchase that covers its feed must not wait for it (deadlock).
   */
  async getForUpdate(db: TxClient, tenantId: string, id: string): Promise<BatchRow | null> {
    await db.$queryRaw`
      SELECT 1 FROM batch WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
    return this.find(db, tenantId, id);
  }

  async place(
    db: TxClient,
    tenantId: string,
    id: string,
  ): Promise<{ farmId: string; unitId: string } | null> {
    return db.batch.findFirst({
      where: { tenantId, id, deletedAt: null },
      select: { farmId: true, unitId: true },
    });
  }

  async runningIds(db: TxClient, tenantId: string): Promise<string[]> {
    const rows = await db.batch.findMany({
      where: { tenantId, status: 'ACTIVE', deletedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((b) => b.id);
  }

  /** What each running batch of a farm ate per day, over the last `days` days that have a record. */
  async dailyFeedKg(db: TxClient, tenantId: string, farmId: string, days: number): Promise<string[]> {
    const rows = await db.$queryRaw<{ kg: string }[]>`
      SELECT avg(r.feed_kg)::numeric(14, 3)::text AS kg
        FROM batch b
        CROSS JOIN LATERAL (
          SELECT feed_kg FROM daily_record
           WHERE batch_id = b.id AND tenant_id = b.tenant_id AND entry_count > 0
           ORDER BY record_date DESC
           LIMIT ${days}
        ) r
       WHERE b.tenant_id = ${tenantId}::uuid AND b.farm_id = ${farmId}::uuid
         AND b.status = 'ACTIVE' AND b.deleted_at IS NULL
       GROUP BY b.id`;
    return rows.map((r) => r.kg);
  }

  /** Oldest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    where: {
      readonly tenantId: string;
      readonly scope: BatchScope;
      readonly status: BatchStatus | undefined;
      readonly speciesId: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<BatchRow[]> {
    const { tenantId, scope, status, speciesId } = where;
    const rows = await db.batch.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(status ? { status } : {}),
        ...(speciesId ? { speciesId } : {}),
        AND: [inBatchScope(scope), after ? { OR: afterPosition(after) } : {}],
      },
      include: WITH_GROUP,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toBatch);
  }

  async scheduleTaskCount(db: TxClient, tenantId: string, batchId: string): Promise<number> {
    return db.scheduleTask.count({ where: { tenantId, batchId } });
  }

  async activeInUnit(db: TxClient, tenantId: string, unitId: string): Promise<string[]> {
    const rows = await db.batch.findMany({
      where: { tenantId, unitId, status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    return rows.map((b) => b.id);
  }

  /** The next number under a code prefix; the lock makes parallel batches of a tenant wait. */
  async nextSequence(db: TxClient, tenantId: string, prefix: string): Promise<number> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${tenantId}:${prefix}`}, 0))`;
    const rows = await db.$queryRaw<{ last: number | null }[]>`
      SELECT max(substr(code, length(${prefix}) + 1)::int) AS last FROM batch
       WHERE tenant_id = ${tenantId}::uuid AND starts_with(code, ${prefix})`;
    return (rows[0]?.last ?? 0) + 1;
  }

  /** Deleted batches too. */
  async changes(
    db: TxClient,
    range: FeedRange,
    where: Prisma.BatchWhereInput,
  ): Promise<{ readonly seq: bigint; readonly batch: BatchRow }[]> {
    const rows = await db.batch.findMany({
      where: { AND: [inFeedRange(range), where] },
      include: WITH_GROUP,
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((b) => ({ seq: b.syncSeq, batch: toBatch(b) }));
  }

  /** Batches whose stored figures changed. */
  async kpiChanges(
    db: TxClient,
    range: FeedRange,
    where: Prisma.BatchWhereInput,
  ): Promise<{ readonly seq: bigint; readonly version: number; readonly batch: BatchRow }[]> {
    const rows = await db.batchKpi.findMany({
      where: { ...inFeedRange(range), batch: { AND: [{ deletedAt: null }, where] } },
      select: { syncSeq: true, version: true, batch: { include: WITH_GROUP } },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((k) => ({ seq: k.syncSeq, version: k.version, batch: toBatch(k.batch) }));
  }

  async create(
    db: TxClient,
    batch: {
      readonly id: string;
      readonly tenantId: string;
      readonly farmId: string;
      readonly unitId: string;
      readonly exclusive: boolean;
      readonly code: string;
      readonly speciesId: string;
      readonly cultureMode: CultureMode;
      readonly fundingType: FundingType;
      readonly dealerLinkId: string | null;
      readonly template: { readonly versionId: string; readonly snapshot: TemplateSnapshot } | null;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: BatchData;
    },
  ): Promise<BatchRow> {
    const { data, template, exclusive, ...row } = batch;
    return toBatch(
      await db.batch.create({
        data: {
          ...row,
          ...toColumns(data),
          exclusiveUnitId: exclusive ? row.unitId : null,
          templateVersionId: template?.versionId ?? null,
          templateSnapshot: template
            ? (template.snapshot as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        },
        include: WITH_GROUP,
      }),
    );
  }

  async update(db: TxClient, id: string, data: BatchData): Promise<BatchRow> {
    return toBatch(await db.batch.update({ where: { id }, data: toColumns(data), include: WITH_GROUP }));
  }

  async close(db: TxClient, id: string, closedAt: Date, closeGraceUntil: Date): Promise<BatchRow> {
    return toBatch(
      await db.batch.update({
        where: { id },
        data: { status: 'CLOSED', closedAt, closeGraceUntil },
        include: WITH_GROUP,
      }),
    );
  }

  /** The current tenant's settings (tenant_self_select). */
  async tenantSettings(db: TxClient, tenantId: string): Promise<unknown> {
    const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    return t?.settings;
  }

  /** Batches of a farm that ran on some day between `from` and `to`, with what left them day by day. */
  async onFarm(
    db: TxClient,
    tenantId: string,
    farmId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<BatchPresence[]> {
    const rows = await db.batch.findMany({
      where: {
        tenantId,
        farmId,
        deletedAt: null,
        startDate: { lte: toColumn(to.toString()) },
        OR: [{ closedAt: null }, { closedAt: { gte: dhakaStartOfDayUtc(from) } }],
      },
      select: {
        id: true,
        unitId: true,
        code: true,
        name: true,
        startDate: true,
        closedAt: true,
        initialQty: true,
        dailyRecords: {
          where: { recordDate: { lt: toColumn(to.toString()) } },
          select: { recordDate: true, mortality: true, culls: true },
        },
        sales: {
          where: { ...SOLD_ANIMALS, saleDate: { lt: toColumn(to.toString()) } },
          select: { saleDate: true, qtyUnits: true },
        },
      },
      orderBy: { code: 'asc' },
    });
    const day = (column: Date): LocalDate => LocalDate.parse(column.toISOString().slice(0, 10));
    return rows.map(({ dailyRecords, sales, startDate, closedAt, ...b }) => ({
      ...b,
      startDate: day(startDate),
      closedOn: closedAt && dhakaDate(closedAt),
      removals: [
        ...dailyRecords.map((d) => ({ date: day(d.recordDate), count: d.mortality + d.culls })),
        ...sales.map((s) => ({ date: day(s.saleDate), count: s.qtyUnits ?? 0 })),
      ],
    }));
  }
}
