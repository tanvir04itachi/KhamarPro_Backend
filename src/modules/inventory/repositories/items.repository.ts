import { Injectable } from '@nestjs/common';
import { type ItemCategory, type Prisma, type StockUnit } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';

export interface ItemData {
  readonly name: string;
  readonly category: ItemCategory;
  readonly unit: StockUnit;
  readonly packSizeKg: string | null;
  readonly dosesPerVial: number | null;
  readonly productId: string | null;
  readonly withdrawalDays: number | null;
  readonly shelfLifeDays: number | null;
}

export interface ItemRow {
  readonly id: string;
  readonly data: ItemData;
  readonly restricted: boolean;
  readonly product: { readonly withdrawalDays: number | null; readonly withdrawalVerified: boolean } | null;
  /** Approved by an expert for the product; null when nobody has (FR-HLT-18). */
  readonly verifiedWithdrawalDays: number | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const WITH_PRODUCT = {
  product: { select: { restricted: true, withdrawalDays: true, withdrawalVerified: true } },
} as const;

const toRow = (i: Prisma.InventoryItemGetPayload<{ include: typeof WITH_PRODUCT }>): ItemRow => ({
  id: i.id,
  data: {
    name: i.name,
    category: i.category,
    unit: i.unit,
    packSizeKg: i.packSizeKg?.toFixed(3) ?? null,
    dosesPerVial: i.dosesPerVial,
    productId: i.productId,
    withdrawalDays: i.withdrawalDays,
    shelfLifeDays: i.shelfLifeDays,
  },
  restricted: i.product?.restricted ?? false,
  product: i.product && {
    withdrawalDays: i.product.withdrawalDays,
    withdrawalVerified: i.product.withdrawalVerified,
  },
  verifiedWithdrawalDays: i.product?.withdrawalVerified ? i.product.withdrawalDays : null,
  version: i.version,
  createdAt: i.createdAt,
  updatedAt: i.updatedAt,
});

/** inventory_item access. Runs in the caller's RLS context. */
@Injectable()
export class ItemsRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<ItemRow | null> {
    const i = await db.inventoryItem.findFirst({ where: { tenantId, id }, include: WITH_PRODUCT });
    return i && toRow(i);
  }

  async findMany(
    db: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, ItemRow>> {
    const rows = await db.inventoryItem.findMany({
      where: { tenantId, id: { in: [...ids] } },
      include: WITH_PRODUCT,
    });
    return new Map(rows.map((i) => [i.id, toRow(i)]));
  }

  /** For an edit; waits for purchases that are counting in the unit of the item. */
  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM inventory_item WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  /** For a purchase: keeps the unit and pack size until it is saved. */
  async holdUnits(db: TxClient, tenantId: string, ids: readonly string[]): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM inventory_item
       WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${[...ids]}::uuid[])
       ORDER BY id FOR SHARE`;
  }

  async hasMoved(db: TxClient, tenantId: string, itemId: string): Promise<boolean> {
    return (await db.stockMovement.findFirst({ where: { tenantId, itemId }, select: { id: true } })) !== null;
  }

  /** Oldest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly category: ItemCategory | undefined;
      readonly q: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<ItemRow[]> {
    const { tenantId, category, q } = filter;
    const rows = await db.inventoryItem.findMany({
      where: {
        tenantId,
        ...(category ? { category } : {}),
        ...(q === undefined ? {} : { name: { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } }),
        ...(after ? { OR: afterPosition(after) } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      include: WITH_PRODUCT,
    });
    return rows.map(toRow);
  }

  async changes(db: TxClient, range: FeedRange): Promise<{ readonly seq: bigint; readonly item: ItemRow }[]> {
    const rows = await db.inventoryItem.findMany({
      where: inFeedRange(range),
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_PRODUCT,
    });
    return rows.map((i) => ({ seq: i.syncSeq, item: toRow(i) }));
  }

  async create(
    db: TxClient,
    item: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: ItemData;
    },
  ): Promise<ItemRow> {
    const { data, ...row } = item;
    return toRow(await db.inventoryItem.create({ data: { ...row, ...data }, include: WITH_PRODUCT }));
  }

  async update(db: TxClient, id: string, data: ItemData): Promise<ItemRow> {
    return toRow(await db.inventoryItem.update({ where: { id }, data, include: WITH_PRODUCT }));
  }
}
