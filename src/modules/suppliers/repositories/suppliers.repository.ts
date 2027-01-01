import { Injectable } from '@nestjs/common';
import { type Prisma, type SupplierType } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';

export interface SupplierData {
  readonly type: SupplierType;
  readonly name: string;
  readonly mobile: string | null;
  readonly address: string | null;
  readonly openingBalance: string;
}

export interface SupplierRow {
  readonly id: string;
  readonly data: SupplierData;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const toRow = (s: Prisma.SupplierGetPayload<object>): SupplierRow => ({
  id: s.id,
  data: {
    type: s.type,
    name: s.name,
    mobile: s.mobile,
    address: s.address,
    openingBalance: s.openingBalance.toFixed(2),
  },
  version: s.version,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

/** supplier access. Runs in the caller's RLS context. */
@Injectable()
export class SuppliersRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<SupplierRow | null> {
    const s = await db.supplier.findFirst({ where: { tenantId, id } });
    return s && toRow(s);
  }

  async findMany(
    db: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, SupplierRow>> {
    const rows = await db.supplier.findMany({ where: { tenantId, id: { in: [...ids] } } });
    return new Map(rows.map((s) => [s.id, toRow(s)]));
  }

  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM supplier WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  /** Oldest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: { readonly tenantId: string; readonly type: SupplierType | undefined },
    limit: number,
    after: CursorPosition | null,
  ): Promise<SupplierRow[]> {
    const { tenantId, type } = filter;
    const rows = await db.supplier.findMany({
      where: { tenantId, ...(type ? { type } : {}), ...(after ? { OR: afterPosition(after) } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
  ): Promise<{ readonly seq: bigint; readonly supplier: SupplierRow }[]> {
    const rows = await db.supplier.findMany({
      where: inFeedRange(range),
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((s) => ({ seq: s.syncSeq, supplier: toRow(s) }));
  }

  async create(
    db: TxClient,
    supplier: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: SupplierData;
    },
  ): Promise<SupplierRow> {
    const { data, ...row } = supplier;
    return toRow(await db.supplier.create({ data: { ...row, ...data } }));
  }

  async update(db: TxClient, id: string, data: SupplierData): Promise<SupplierRow> {
    return toRow(await db.supplier.update({ where: { id }, data }));
  }
}
