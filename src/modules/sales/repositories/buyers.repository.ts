import { Injectable } from '@nestjs/common';
import { type BuyerType, type Prisma } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';

export interface BuyerData {
  readonly type: BuyerType;
  readonly name: string;
  readonly mobile: string | null;
  readonly address: string | null;
  readonly openingBalance: string;
}

export interface BuyerRow {
  readonly id: string;
  readonly data: BuyerData;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const toRow = (b: Prisma.BuyerGetPayload<object>): BuyerRow => ({
  id: b.id,
  data: {
    type: b.type,
    name: b.name,
    mobile: b.mobile,
    address: b.address,
    openingBalance: b.openingBalance.toFixed(2),
  },
  version: b.version,
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
});

/** buyer access. Runs in the caller's RLS context. */
@Injectable()
export class BuyersRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<BuyerRow | null> {
    const b = await db.buyer.findFirst({ where: { tenantId, id } });
    return b && toRow(b);
  }

  /** Whatever changes what a buyer owes takes this lock first, after that of the batch. */
  async getForUpdate(db: TxClient, tenantId: string, id: string): Promise<BuyerRow | null> {
    await db.$queryRaw`
      SELECT 1 FROM buyer WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return this.find(db, tenantId, id);
  }

  async findMany(
    db: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, BuyerRow>> {
    const rows = await db.buyer.findMany({ where: { tenantId, id: { in: [...ids] } } });
    return new Map(rows.map((b) => [b.id, toRow(b)]));
  }

  /** Oldest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: { readonly tenantId: string; readonly type: BuyerType | undefined },
    limit: number,
    after: CursorPosition | null,
  ): Promise<BuyerRow[]> {
    const { tenantId, type } = filter;
    const rows = await db.buyer.findMany({
      where: { tenantId, ...(type ? { type } : {}), ...(after ? { OR: afterPosition(after) } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
  ): Promise<{ readonly seq: bigint; readonly buyer: BuyerRow }[]> {
    const rows = await db.buyer.findMany({
      where: inFeedRange(range),
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((b) => ({ seq: b.syncSeq, buyer: toRow(b) }));
  }

  async create(
    db: TxClient,
    buyer: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: BuyerData;
    },
  ): Promise<BuyerRow> {
    const { data, ...row } = buyer;
    return toRow(await db.buyer.create({ data: { ...row, ...data } }));
  }

  async update(db: TxClient, id: string, data: BuyerData): Promise<BuyerRow> {
    return toRow(await db.buyer.update({ where: { id }, data }));
  }
}
