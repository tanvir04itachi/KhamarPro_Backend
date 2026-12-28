import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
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

const ZERO: BatchTotals = { mortality: 0, culls: 0, lost: 0, sold: 0, feedKg: '0.000' };

/** batch_adjustment and batch_kpi access (FR-BAT-08, AC-13). Runs in the caller's RLS context. */
@Injectable()
export class BatchKpiRepository {
  /**
   * What changed each batch so far. Only adjustments exist yet; daily records (B15), sales and transfers
   * add their sums here.
   */
  async totals(
    db: TxClient,
    tenantId: string,
    batchIds: readonly string[],
  ): Promise<ReadonlyMap<string, BatchTotals>> {
    const rows = await db.batchAdjustment.groupBy({
      by: ['batchId'],
      where: { tenantId, batchId: { in: [...batchIds] } },
      _sum: { mortality: true, culls: true, lost: true, feedKg: true },
    });
    const found = new Map(
      rows.map((r) => [
        r.batchId,
        {
          mortality: r._sum.mortality ?? 0,
          culls: r._sum.culls ?? 0,
          lost: r._sum.lost ?? 0,
          sold: 0,
          feedKg: r._sum.feedKg?.toFixed(3) ?? '0.000',
        },
      ]),
    );
    return new Map(batchIds.map((id) => [id, found.get(id) ?? ZERO]));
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
