import { Injectable } from '@nestjs/common';
import { type AdjustmentReason, type AdjustmentStatus, type Prisma } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';

export interface AdjustmentData {
  readonly farmId: string;
  readonly itemId: string;
  readonly qty: string;
  readonly reason: AdjustmentReason;
  readonly note: string;
}

const WITH_ITEM = { item: { select: { name: true, unit: true } } } as const;

const toRow = (a: Prisma.StockAdjustmentGetPayload<{ include: typeof WITH_ITEM }>) => ({
  id: a.id,
  data: {
    farmId: a.farmId,
    itemId: a.itemId,
    qty: a.qty.toFixed(3),
    reason: a.reason,
    note: a.note,
  } satisfies AdjustmentData,
  itemName: a.item.name,
  unit: a.item.unit,
  status: a.status,
  createdBy: a.createdBy,
  decidedBy: a.decidedBy,
  decidedAt: a.decidedAt,
  decisionNote: a.decisionNote,
  version: a.version,
  createdAt: a.createdAt,
});
export type AdjustmentRow = ReturnType<typeof toRow>;

export interface Decision {
  readonly status: Exclude<AdjustmentStatus, 'PENDING'>;
  readonly decidedBy: string;
  readonly decidedAt: Date;
  readonly decisionNote: string | null;
}

/** stock_adjustment access. Runs in the caller's RLS context. */
@Injectable()
export class AdjustmentsRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<AdjustmentRow | null> {
    const a = await db.stockAdjustment.findFirst({ where: { tenantId, id }, include: WITH_ITEM });
    return a && toRow(a);
  }

  /** So that only one decision counts. */
  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM stock_adjustment
       WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  /** Oldest first; `farmIds` null = every farm. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly status: AdjustmentStatus | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<AdjustmentRow[]> {
    const { tenantId, farmIds, status } = filter;
    const rows = await db.stockAdjustment.findMany({
      where: {
        tenantId,
        ...(farmIds ? { farmId: { in: [...farmIds] } } : {}),
        ...(status ? { status } : {}),
        ...(after ? { OR: afterPosition(after) } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      include: WITH_ITEM,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly adjustment: AdjustmentRow }[]> {
    const rows = await db.stockAdjustment.findMany({
      where: { ...inFeedRange(range), ...(farmIds ? { farmId: { in: [...farmIds] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_ITEM,
    });
    return rows.map((a) => ({ seq: a.syncSeq, adjustment: toRow(a) }));
  }

  async create(
    db: TxClient,
    adjustment: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: AdjustmentData;
      readonly decision: Decision | null;
    },
  ): Promise<AdjustmentRow> {
    const { data, decision, ...row } = adjustment;
    const values = { ...row, ...data, status: 'PENDING' as const, ...decision };
    return toRow(await db.stockAdjustment.create({ data: values, include: WITH_ITEM }));
  }

  async decide(db: TxClient, id: string, decision: Decision): Promise<AdjustmentRow> {
    return toRow(
      await db.stockAdjustment.update({ where: { id }, data: { ...decision }, include: WITH_ITEM }),
    );
  }
}
