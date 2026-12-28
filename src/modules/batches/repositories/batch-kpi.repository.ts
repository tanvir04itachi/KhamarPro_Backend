import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { toDecimal, toFixedString } from '../../../shared/money';
import { type BatchTotals } from '../domain/batch.rules';
import { type BatchKpis } from '../domain/batch-kpis';

export type AdjustmentKind = 'CLOSE_REMAINDER' | 'POST_CLOSE' | 'PLACEMENT';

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
  /** What changed each batch so far: its days and its adjustments. Sales and transfers add theirs here. */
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
    const daysOf = new Map(days.map((r) => [r.batchId, r._sum]));
    const adjustedOf = new Map(adjusted.map((r) => [r.batchId, r._sum]));
    return new Map(
      batchIds.map((id) => {
        const d = daysOf.get(id);
        const a = adjustedOf.get(id);
        return [
          id,
          {
            mortality: (d?.mortality ?? 0) + (a?.mortality ?? 0),
            culls: (d?.culls ?? 0) + (a?.culls ?? 0),
            lost: a?.lost ?? 0,
            sold: 0,
            feedKg: toFixedString(
              toDecimal(d?.feedKg?.toFixed() ?? 0).plus(toDecimal(a?.feedKg?.toFixed() ?? 0)),
              3,
            ),
          },
        ];
      }),
    );
  }

  /** The first day somebody recorded; the batch cannot have been placed later. */
  async firstRecordDate(db: TxClient, tenantId: string, batchId: string): Promise<string | null> {
    const first = await db.dailyRecord.findFirst({
      where: { tenantId, batchId },
      orderBy: { recordDate: 'asc' },
      select: { recordDate: true },
    });
    return first?.recordDate.toISOString().slice(0, 10) ?? null;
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

  /** Stores the figures as of the last write, for sync and reports. */
  async save(db: TxClient, tenantId: string, batchId: string, kpis: BatchKpis): Promise<void> {
    const row = { ...kpis, asOf: new Date(`${kpis.asOf}T00:00:00Z`) };
    await db.batchKpi.upsert({
      where: { batchId },
      create: { tenantId, batchId, ...row },
      update: row,
    });
  }
}
