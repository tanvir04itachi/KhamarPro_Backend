import { Injectable } from '@nestjs/common';
import { type ItemCategory, type MovementType, type Prisma, type StockUnit } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type Balance } from '../domain/purchase.rules';
import { betweenDays, dayOf, type DayRange, fromColumn, toColumn } from './purchases.repository';

/** More lots than a screen can show; the devices get all of them through the sync. */
const MAX_LOTS = 200;

const WITH_ITEM = {
  item: { select: { name: true, unit: true } },
  purchaseLine: { select: { batchNo: true } },
} as const;

type LotRecord = Prisma.StockLotGetPayload<{ include: typeof WITH_ITEM }>;

const toLot = (l: LotRecord) => ({
  id: l.id,
  itemId: l.itemId,
  itemName: l.item.name,
  unit: l.item.unit,
  farmId: l.farmId,
  batchNo: l.purchaseLine?.batchNo ?? null,
  receivedOn: fromColumn(l.receivedOn),
  expiryDate: l.expiryDate && fromColumn(l.expiryDate),
  qtyIn: l.qtyIn.toFixed(3),
  qtyRemaining: l.qtyRemaining.toFixed(3),
  unitCost: l.unitCost.toFixed(6),
});
export type LotRow = ReturnType<typeof toLot>;

const toMovement = (m: Prisma.StockMovementGetPayload<object>) => ({
  id: m.id,
  itemId: m.itemId,
  farmId: m.farmId,
  lotId: m.lotId,
  type: m.type,
  qty: m.qty.toFixed(3),
  unitCost: m.unitCost.toFixed(6),
  value: m.value.toFixed(2),
  refType: m.refType,
  refId: m.refId,
  batchId: m.batchId,
  movedOn: fromColumn(m.movedOn),
  reason: m.reason,
  createdAt: m.createdAt.toISOString(),
});
export type MovementRow = ReturnType<typeof toMovement>;

/** A row on its way to the devices. */
export interface Change<Row> {
  readonly id: string;
  readonly seq: bigint;
  readonly version: number;
  readonly data: Row;
}

interface BalanceRow extends Balance {
  readonly itemId: string;
  readonly farmId: string;
}

interface StockItemRow extends Balance {
  readonly itemId: string;
  readonly name: string;
  readonly category: ItemCategory;
  readonly unit: StockUnit;
  readonly packSizeKg: string | null;
  readonly dosesPerVial: number | null;
  readonly nextExpiry: string | null;
}

const toBalance = (b: Prisma.StockBalanceGetPayload<object>): Balance => ({
  qtyOnHand: b.qtyOnHand.toFixed(3),
  avgCost: b.avgCost.toFixed(6),
  value: b.value.toFixed(2),
});

const onFarms = (farmIds: readonly string[] | null) => (farmIds ? { farmId: { in: [...farmIds] } } : {});

/** stock_lot, stock_movement and stock_balance access. Runs in the caller's RLS context. */
@Injectable()
export class StockRepository {
  /** Locks the stock of these items on a farm, in a fixed order, and creates what is missing. */
  async lockBalances(
    db: TxClient,
    tenantId: string,
    farmId: string,
    itemIds: readonly string[],
  ): Promise<Map<string, Balance>> {
    const ids = [...new Set(itemIds)].sort();
    await db.stockBalance.createMany({
      data: ids.map((itemId) => ({ tenantId, farmId, itemId })),
      skipDuplicates: true,
    });
    await db.$queryRaw`
      SELECT 1 FROM stock_balance
       WHERE tenant_id = ${tenantId}::uuid AND farm_id = ${farmId}::uuid AND item_id = ANY(${ids}::uuid[])
       ORDER BY item_id FOR UPDATE`;
    const rows = await db.stockBalance.findMany({ where: { tenantId, farmId, itemId: { in: ids } } });
    return new Map(rows.map((b) => [b.itemId, toBalance(b)]));
  }

  async saveBalance(db: TxClient, farmId: string, itemId: string, balance: Balance): Promise<void> {
    await db.stockBalance.update({ where: { itemId_farmId: { itemId, farmId } }, data: { ...balance } });
  }

  /** One lot with the movement that brought it in. */
  async receive(
    db: TxClient,
    lot: {
      readonly id: string;
      readonly movementId: string;
      readonly type: MovementType;
      readonly tenantId: string;
      readonly farmId: string;
      readonly itemId: string;
      readonly purchaseLineId: string;
      readonly qty: string;
      readonly unitCost: string;
      readonly value: string;
      readonly expiryDate: string | null;
      readonly receivedOn: string;
      readonly refType: string;
      readonly refId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { tenantId, farmId, itemId, unitCost, createdAt } = lot;
    const day = toColumn(lot.receivedOn);
    const same = { tenantId, farmId, itemId, unitCost, createdAt };
    await db.stockLot.create({
      data: {
        ...same,
        id: lot.id,
        purchaseLineId: lot.purchaseLineId,
        qtyIn: lot.qty,
        qtyRemaining: lot.qty,
        expiryDate: lot.expiryDate && toColumn(lot.expiryDate),
        receivedOn: day,
      },
    });
    await db.stockMovement.create({
      data: {
        ...same,
        id: lot.movementId,
        lotId: lot.id,
        type: lot.type,
        qty: lot.qty,
        value: lot.value,
        refType: lot.refType,
        refId: lot.refId,
        movedOn: day,
        createdBy: lot.createdBy,
      },
    });
  }

  /** Everything that was ever in stock on the farm, by category and name. */
  async overview(db: TxClient, tenantId: string, farmId: string): Promise<StockItemRow[]> {
    const rows = await db.stockBalance.findMany({
      where: { tenantId, farmId },
      include: { item: true },
      orderBy: [{ item: { category: 'asc' } }, { item: { name: 'asc' } }, { itemId: 'asc' }],
    });
    const expiries = await db.stockLot.groupBy({
      by: ['itemId'],
      where: { tenantId, farmId, qtyRemaining: { gt: 0 } },
      _min: { expiryDate: true },
    });
    const expiryOf = new Map(expiries.map((e) => [e.itemId, e._min.expiryDate]));
    return rows.map(({ item, ...b }) => {
      const expiry = expiryOf.get(b.itemId);
      return {
        itemId: b.itemId,
        name: item.name,
        category: item.category,
        unit: item.unit,
        packSizeKg: item.packSizeKg?.toFixed(3) ?? null,
        dosesPerVial: item.dosesPerVial,
        ...toBalance(b),
        nextExpiry: expiry ? fromColumn(expiry) : null,
      };
    });
  }

  /** Lots that still hold something, in the order they are used up. */
  async lots(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly itemId: string;
      readonly farmIds: readonly string[] | null;
    },
  ): Promise<LotRow[]> {
    const rows = await db.stockLot.findMany({
      where: {
        tenantId: filter.tenantId,
        itemId: filter.itemId,
        qtyRemaining: { gt: 0 },
        ...onFarms(filter.farmIds),
      },
      orderBy: [{ receivedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_LOTS,
      include: WITH_ITEM,
    });
    return rows.map(toLot);
  }

  /** What expires up to `until`, expired lots included, soonest first. */
  async expiring(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly until: LocalDate;
    },
  ): Promise<LotRow[]> {
    const rows = await db.stockLot.findMany({
      where: {
        tenantId: filter.tenantId,
        qtyRemaining: { gt: 0 },
        expiryDate: { lte: toColumn(filter.until.toString()) },
        ...onFarms(filter.farmIds),
      },
      orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
      take: MAX_LOTS,
      include: WITH_ITEM,
    });
    return rows.map(toLot);
  }

  /** Newest day first. Returns one row more than `limit`. */
  async movements(
    db: TxClient,
    filter: DayRange & {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly itemId: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<MovementRow[]> {
    const last = after && dayOf(after);
    const rows = await db.stockMovement.findMany({
      where: {
        AND: [
          {
            tenantId: filter.tenantId,
            movedOn: betweenDays(filter),
            ...onFarms(filter.farmIds),
            ...(filter.itemId ? { itemId: filter.itemId } : {}),
          },
          last ? { OR: [{ movedOn: { lt: last.day } }, { movedOn: last.day, id: { lt: last.id } }] } : {},
        ],
      },
      orderBy: [{ movedOn: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    return rows.map(toMovement);
  }

  async lotChanges(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<Change<LotRow>[]> {
    const rows = await db.stockLot.findMany({ ...page(range, farmIds), include: WITH_ITEM });
    return rows.map((l) => ({ id: l.id, seq: l.syncSeq, version: l.version, data: toLot(l) }));
  }

  async movementChanges(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<Change<MovementRow>[]> {
    const rows = await db.stockMovement.findMany(page(range, farmIds));
    return rows.map((m) => ({ id: m.id, seq: m.syncSeq, version: m.version, data: toMovement(m) }));
  }

  async balanceChanges(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<Change<BalanceRow>[]> {
    const rows = await db.stockBalance.findMany(page(range, farmIds));
    return rows.map((b) => ({
      id: `${b.itemId}:${b.farmId}`,
      seq: b.syncSeq,
      version: b.version,
      data: { itemId: b.itemId, farmId: b.farmId, ...toBalance(b) },
    }));
  }
}

const page = (range: FeedRange, farmIds: readonly string[] | null) => ({
  where: { ...inFeedRange(range), ...onFarms(farmIds) },
  orderBy: { syncSeq: 'asc' as const },
  take: range.limit,
});
