import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { ANIMAL_PRODUCTS } from '../../../shared/calculations';
import { LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { type BatchSales, type BatchTotals } from '../domain/batch.rules';
import { type BatchKpis } from '../domain/batch-kpis';
import { type Removal, type SoldAnimals } from '../domain/batch-presence';

export type AdjustmentKind = 'CLOSE_REMAINDER' | 'POST_CLOSE' | 'PLACEMENT';

const fromColumn = (column: Date): LocalDate => LocalDate.parse(column.toISOString().slice(0, 10));

/** Sales that took animals out of a batch. */
export const SOLD_ANIMALS = {
  cancelledAt: null,
  productType: { in: [...ANIMAL_PRODUCTS] },
} satisfies Prisma.SaleWhereInput;

export interface AdjustmentRow {
  readonly id: string;
  readonly batchId: string;
  readonly kind: string;
  readonly mortality: number;
  readonly culls: number;
  readonly lost: number;
  readonly feedKg: string;
  readonly reason: string;
  readonly createdBy: string | null;
  readonly createdAt: Date;
}

/** The costs of a batch on the day it was closed; `overheadCost` is null until its shares are settled. */
export interface ClosingCost {
  readonly closedAt: Date;
  readonly feedCost: string;
  readonly healthCost: string;
  readonly expenseCost: string;
  readonly overheadCost: string | null;
}

/** The columns of batch_kpi. Of the money only the total cost is one: the rest is in the movements, expenses and sales. */
function toColumns({
  feedCost: _feed,
  healthCost: _health,
  expenseCost: _expense,
  overheadCost: _overhead,
  revenue: _revenue,
  salesDue: _due,
  soldWeightKg: _sold,
  liveWeightKg: _live,
  breakEvenPricePerKg: _breakEven,
  ...figures
}: BatchKpis) {
  const column = (date: string): Date => new Date(`${date}T00:00:00Z`);
  return {
    ...figures,
    asOf: column(figures.asOf),
    latestSampleDate: figures.latestSampleDate && column(figures.latestSampleDate),
    withdrawalBlockedUntil: figures.withdrawalBlockedUntil && column(figures.withdrawalBlockedUntil),
  };
}

function sameValue(stored: unknown, wanted: string | number | Date | null): boolean {
  if (stored instanceof Date && wanted instanceof Date) return stored.getTime() === wanted.getTime();
  if (Prisma.Decimal.isDecimal(stored)) return wanted !== null && stored.equals(String(wanted));
  return stored === wanted;
}

type AdjustmentRecord = Prisma.BatchAdjustmentGetPayload<object>;

const toAdjustment = (a: AdjustmentRecord): AdjustmentRow => ({
  id: a.id,
  batchId: a.batchId,
  kind: a.kind,
  mortality: a.mortality,
  culls: a.culls,
  lost: a.lost,
  feedKg: a.feedKg.toFixed(3),
  reason: a.reason,
  createdBy: a.createdBy,
  createdAt: a.createdAt,
});

/** batch_adjustment and batch_kpi access (FR-BAT-08, AC-13). Runs in the caller's RLS context. */
@Injectable()
export class BatchKpiRepository {
  /** What changed each batch so far: its days, its adjustments, its costs and its sales. Transfers add theirs here. */
  async totals(
    db: TxClient,
    tenantId: string,
    batchIds: readonly string[],
  ): Promise<ReadonlyMap<string, BatchTotals>> {
    const where = { tenantId, batchId: { in: [...batchIds] } };
    const days = await db.dailyRecord.groupBy({
      by: ['batchId'],
      where,
      _sum: { mortality: true, culls: true, feedKg: true },
    });
    const adjusted = await db.batchAdjustment.groupBy({
      by: ['batchId'],
      where,
      _sum: { mortality: true, culls: true, lost: true, feedKg: true },
    });
    const costs = await db.stockMovement.groupBy({
      by: ['batchId', 'refType'],
      where: { ...where, type: 'CONSUME' },
      _sum: { value: true },
    });
    // What went out has a negative value.
    const costOf = (batchId: string, health: boolean): string => {
      const own = costs.filter((c) => c.batchId === batchId && (c.refType === 'HEALTH_EVENT') === health);
      return toFixedString(sum(own.map((c) => c._sum.value?.toFixed() ?? 0)).negated(), 2);
    };
    const expenses = await db.expense.groupBy({
      by: ['batchId'],
      where: { ...where, cancelledAt: null },
      _sum: { amount: true },
    });
    const shares = await db.expenseAllocation.groupBy({ by: ['batchId'], where, _sum: { amount: true } });
    const expenseOf = new Map(expenses.map((e) => [e.batchId, e._sum.amount?.toFixed(2)]));
    const shareOf = new Map(shares.map((s) => [s.batchId, s._sum.amount?.toFixed(2)]));
    const samples = await this.latestSamples(db, tenantId, batchIds);
    const withdrawals = await db.healthEvent.groupBy({
      by: ['batchId'],
      where: { ...where, cancelledAt: null, withdrawalVerified: true },
      _max: { withdrawalUntil: true },
    });
    const blockedOf = new Map(withdrawals.map((r) => [r.batchId, r._max.withdrawalUntil]));
    const sales = await this.sales(db, tenantId, batchIds);
    const daysOf = new Map(days.map((r) => [r.batchId, r._sum]));
    const adjustedOf = new Map(adjusted.map((r) => [r.batchId, r._sum]));
    return new Map(
      batchIds.map((id) => {
        const d = daysOf.get(id);
        const a = adjustedOf.get(id);
        const latestSample = samples.get(id);
        const sold = sales.get(id);
        const blockedUntil = blockedOf.get(id);
        return [
          id,
          {
            mortality: (d?.mortality ?? 0) + (a?.mortality ?? 0),
            culls: (d?.culls ?? 0) + (a?.culls ?? 0),
            lost: a?.lost ?? 0,
            sold: sold?.units ?? 0,
            feedKg: toFixedString(
              toDecimal(d?.feedKg?.toFixed() ?? 0).plus(toDecimal(a?.feedKg?.toFixed() ?? 0)),
              3,
            ),
            feedCost: costOf(id, false),
            healthCost: costOf(id, true),
            expenseCost: expenseOf.get(id) ?? '0.00',
            overheadCost: shareOf.get(id) ?? '0.00',
            ...(sold ? { sales: sold.sales } : {}),
            ...(latestSample ? { latestSample } : {}),
            ...(blockedUntil ? { withdrawalBlockedUntil: blockedUntil.toISOString().slice(0, 10) } : {}),
          },
        ];
      }),
    );
  }

  /** Per batch with a sale that counts. Only animals leave the population; litter adds to the revenue. */
  private async sales(
    db: TxClient,
    tenantId: string,
    batchIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly units: number; readonly sales: BatchSales }>> {
    const rows = await db.sale.groupBy({
      by: ['batchId', 'productType'],
      where: { tenantId, batchId: { in: [...batchIds] }, cancelledAt: null },
      _sum: { qtyUnits: true, settlementWeightKg: true, netAmount: true, due: true },
    });
    const total = (values: readonly (Prisma.Decimal | null)[], scale: number): string =>
      toFixedString(sum(values.map((v) => v?.toFixed() ?? 0)), scale);
    return new Map(
      [...new Set(rows.map((r) => r.batchId))].map((id) => {
        const own = rows.filter((r) => r.batchId === id);
        const animals = own.filter((r) => ANIMAL_PRODUCTS.includes(r.productType));
        return [
          id,
          {
            units: animals.reduce((n, r) => n + (r._sum.qtyUnits ?? 0), 0),
            sales: {
              weightKg: total(
                animals.map((r) => r._sum.settlementWeightKg),
                3,
              ),
              revenue: total(
                own.map((r) => r._sum.netAmount),
                2,
              ),
              due: total(
                own.map((r) => r._sum.due),
                2,
              ),
            },
          },
        ];
      }),
    );
  }

  /** Of the latest day; when a day was weighed again, the sample that was saved last. */
  private async latestSamples(
    db: TxClient,
    tenantId: string,
    batchIds: readonly string[],
  ): Promise<ReadonlyMap<string, NonNullable<BatchTotals['latestSample']>>> {
    const rows = await db.$queryRaw<{ batchId: string; sampleDate: string; avgWeightKg: string }[]>`
      SELECT DISTINCT ON (batch_id)
             batch_id::text AS "batchId", sample_date::text AS "sampleDate", avg_weight_kg::text AS "avgWeightKg"
        FROM sample
       WHERE tenant_id = ${tenantId}::uuid AND batch_id = ANY(${[...batchIds]}::uuid[])
       ORDER BY batch_id, sample_date DESC, sync_seq DESC`;
    return new Map(rows.map(({ batchId, ...sample }) => [batchId, sample]));
  }

  /** All feed in the store of a farm; null when none was ever there. */
  async feedOnHandKg(db: TxClient, tenantId: string, farmId: string): Promise<string | null> {
    const stock = await db.stockBalance.aggregate({
      where: { tenantId, farmId, item: { category: 'FEED' } },
      _sum: { qtyOnHand: true },
    });
    return stock._sum.qtyOnHand?.toFixed(3) ?? null;
  }

  /**
   * Take this before reading the totals of a write: a purchase may change the feed cost of a batch it does
   * not lock, and the later of the two has to see both.
   */
  async lockFigures(db: TxClient, tenantId: string, batchIds: readonly string[]): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM batch_kpi
       WHERE tenant_id = ${tenantId}::uuid AND batch_id = ANY(${[...batchIds]}::uuid[])
       ORDER BY batch_id FOR UPDATE`;
  }

  /** Only the cost: nothing else of the batch changed, and its row may not be locked. */
  async saveCost(db: TxClient, tenantId: string, batchId: string, costToDate: string): Promise<void> {
    await db.batchKpi.updateMany({ where: { tenantId, batchId }, data: { costToDate } });
  }

  /** What the batch had cost when it was closed (B30). */
  async addClosingCost(
    db: TxClient,
    tenantId: string,
    batchId: string,
    closedAt: Date,
    { feedCost, healthCost, expenseCost }: Pick<BatchKpis, 'feedCost' | 'healthCost' | 'expenseCost'>,
  ): Promise<void> {
    await db.batchClosingCost.create({
      data: { tenantId, batchId, closedAt, feedCost, healthCost, expenseCost },
    });
  }

  /** The first time after closing that the common costs were shared. */
  async addClosingOverhead(db: TxClient, tenantId: string, batchId: string): Promise<void> {
    const shares = await db.expenseAllocation.aggregate({
      where: { tenantId, batchId },
      _sum: { amount: true },
    });
    await db.batchClosingCost.updateMany({
      where: { tenantId, batchId, overheadCost: null },
      data: { overheadCost: shares._sum.amount ?? 0 },
    });
  }

  async closingCost(db: TxClient, tenantId: string, batchId: string): Promise<ClosingCost | null> {
    const c = await db.batchClosingCost.findFirst({ where: { tenantId, batchId } });
    return (
      c && {
        closedAt: c.closedAt,
        feedCost: c.feedCost.toFixed(2),
        healthCost: c.healthCost.toFixed(2),
        expenseCost: c.expenseCost.toFixed(2),
        overheadCost: c.overheadCost?.toFixed(2) ?? null,
      }
    );
  }

  async removals(db: TxClient, tenantId: string, batchId: string): Promise<Removal[]> {
    const days = await db.dailyRecord.findMany({
      where: { tenantId, batchId, OR: [{ mortality: { gt: 0 } }, { culls: { gt: 0 } }] },
      select: { recordDate: true, mortality: true, culls: true },
    });
    return [
      ...days.map((d) => ({ date: fromColumn(d.recordDate), count: d.mortality + d.culls })),
      ...(await this.sold(db, tenantId, batchId)),
    ];
  }

  async sold(db: TxClient, tenantId: string, batchId: string): Promise<SoldAnimals[]> {
    const rows = await db.sale.findMany({
      where: { tenantId, batchId, ...SOLD_ANIMALS },
      select: { saleDate: true, qtyUnits: true, settlementWeightKg: true },
    });
    return rows.map((s) => ({
      date: fromColumn(s.saleDate),
      count: s.qtyUnits ?? 0,
      weightKg: s.settlementWeightKg?.toFixed(3) ?? '0.000',
    }));
  }

  /** The first day somebody recorded, weighed, treated or sold; the batch cannot have been placed later. */
  async firstRecordDate(db: TxClient, tenantId: string, batchId: string): Promise<string | null> {
    const first = await db.dailyRecord.findFirst({
      where: { tenantId, batchId },
      orderBy: { recordDate: 'asc' },
      select: { recordDate: true },
    });
    const weighed = await db.sample.findFirst({
      where: { tenantId, batchId },
      orderBy: { sampleDate: 'asc' },
      select: { sampleDate: true },
    });
    const treated = await db.healthEvent.findFirst({
      where: { tenantId, batchId, cancelledAt: null },
      orderBy: { eventDate: 'asc' },
      select: { eventDate: true },
    });
    const sold = await db.sale.findFirst({
      where: { tenantId, batchId, cancelledAt: null },
      orderBy: { saleDate: 'asc' },
      select: { saleDate: true },
    });
    const days = [first?.recordDate, weighed?.sampleDate, treated?.eventDate, sold?.saleDate].flatMap((d) =>
      d ? [d.toISOString().slice(0, 10)] : [],
    );
    return days.sort()[0] ?? null;
  }

  async findAdjustment(db: TxClient, tenantId: string, id: string): Promise<AdjustmentRow | null> {
    const a = await db.batchAdjustment.findFirst({ where: { tenantId, id } });
    return a ? toAdjustment(a) : null;
  }

  async addAdjustment(
    db: TxClient,
    a: {
      readonly id: string;
      readonly tenantId: string;
      readonly batchId: string;
      readonly kind: AdjustmentKind;
      readonly mortality?: number;
      readonly culls?: number;
      readonly lost?: number;
      readonly feedKg?: string;
      readonly changes?: Readonly<Record<string, { readonly from: unknown; readonly to: unknown }>>;
      readonly reason: string;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<AdjustmentRow> {
    const { changes, ...row } = a;
    return toAdjustment(
      await db.batchAdjustment.create({
        data: { ...row, changes: changes ? (changes as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
      }),
    );
  }

  /** Whether the stored figures are missing or other than these. */
  async differs(db: TxClient, tenantId: string, batchId: string, kpis: BatchKpis): Promise<boolean> {
    const stored = await db.batchKpi.findFirst({ where: { tenantId, batchId } });
    if (!stored) return true;
    const wanted = Object.entries(toColumns(kpis)) as [keyof typeof stored, string | number | Date | null][];
    return wanted.some(([key, value]) => !sameValue(stored[key], value));
  }

  /** Stores the figures as of the last write, for sync and reports. */
  async save(db: TxClient, tenantId: string, batchId: string, kpis: BatchKpis): Promise<void> {
    const row = toColumns(kpis);
    await db.batchKpi.upsert({
      where: { batchId },
      create: { tenantId, batchId, ...row },
      update: row,
    });
  }
}
