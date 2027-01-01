import { Injectable } from '@nestjs/common';
import { type ItemCategory, Prisma, type StockUnit } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { type LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type Balance, type CostingMethod, type Owed, StockAccount, type Taken } from '../domain/costing';
import { type Booked, type Correction, type History } from '../domain/replay';
import { betweenDays, dayOf, type DayRange, fromColumn, toColumn } from './purchases.repository';

/** More lots than a screen can show; the devices get all of them through the sync. */
const MAX_LOTS = 200;

/** The order in which lots are used up. */
const OLDEST_FIRST: Prisma.StockLotOrderByWithRelationInput[] = [
  { receivedOn: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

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
  createdBy: m.createdBy,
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
  /**
   * The stock of these items on a farm, locked in a fixed order; what is missing is created. The lots
   * that the record `correctedRef` used are loaded even when nothing is left of them.
   */
  async openAccounts(
    db: TxClient,
    where: {
      readonly tenantId: string;
      readonly farmId: string;
      readonly itemIds: readonly string[];
      readonly correctedRef?: string;
    },
    method: CostingMethod,
  ): Promise<Map<string, StockAccount>> {
    const { tenantId, farmId, correctedRef } = where;
    const ids = [...new Set(where.itemIds)].sort();
    await db.stockBalance.createMany({
      data: ids.map((itemId) => ({ tenantId, farmId, itemId })),
      skipDuplicates: true,
    });
    await this.lockBalances(db, tenantId, farmId, ids);
    // Read under the lock: a purchase may just have covered what the record used without stock.
    const used = correctedRef ? await this.takenBy(db, tenantId, correctedRef) : [];
    const usedLots = used.flatMap((t) => (t.lotId ? [t.lotId] : []));
    const balances = await db.stockBalance.findMany({ where: { tenantId, farmId, itemId: { in: ids } } });
    const lots = await db.stockLot.findMany({
      where: {
        tenantId,
        farmId,
        itemId: { in: ids },
        OR: [{ qtyRemaining: { gt: 0 } }, { id: { in: usedLots } }],
      },
      orderBy: OLDEST_FIRST,
    });
    const owed = await this.owed(db, tenantId, farmId, ids);
    return new Map(
      balances.map((b) => [
        b.itemId,
        new StockAccount(
          method,
          toBalance(b),
          lots
            .filter((l) => l.itemId === b.itemId)
            .map((l) => ({
              id: l.id,
              receivedOn: fromColumn(l.receivedOn),
              qtyRemaining: l.qtyRemaining.toFixed(3),
              unitCost: l.unitCost.toFixed(6),
            })),
          owed.filter((o) => o.itemId === b.itemId),
        ),
      ]),
    );
  }

  /** In a fixed order. */
  async lockBalances(
    db: TxClient,
    tenantId: string,
    farmId: string,
    itemIds: readonly string[],
  ): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM stock_balance
       WHERE tenant_id = ${tenantId}::uuid AND farm_id = ${farmId}::uuid
         AND item_id = ANY(${[...itemIds]}::uuid[])
       ORDER BY item_id FOR UPDATE`;
  }

  /** What was used without stock and is not covered yet, in the order it was used. */
  private async owed(
    db: TxClient,
    tenantId: string,
    farmId: string,
    itemIds: readonly string[],
  ): Promise<(Owed & { readonly itemId: string })[]> {
    const rows = await db.$queryRaw<
      {
        itemId: string;
        type: 'CONSUME' | 'ADJUST';
        refType: string;
        refId: string;
        batchId: string | null;
        movedOn: string;
        reason: string | null;
        qty: string;
        value: string;
      }[]
    >`
      SELECT item_id::text AS "itemId", ref_type AS "refType", ref_id::text AS "refId",
             batch_id::text AS "batchId", max(moved_on)::text AS "movedOn", max(reason) AS reason,
             max(type::text) AS type, (-sum(qty))::text AS qty, (-sum(value))::text AS value
        FROM stock_movement
       WHERE tenant_id = ${tenantId}::uuid AND farm_id = ${farmId}::uuid
         AND item_id = ANY(${[...itemIds]}::uuid[]) AND lot_id IS NULL
       GROUP BY item_id, ref_type, ref_id, batch_id
      HAVING sum(qty) <> 0
       ORDER BY min(sync_seq)`;
    return rows.map(({ itemId, qty, value, ...purpose }) => ({ itemId, qty, value, purpose }));
  }

  /** What one record has taken so far, net of its corrections. */
  async takenBy(
    db: TxClient,
    tenantId: string,
    refId: string,
  ): Promise<(Taken & { readonly itemId: string })[]> {
    return db.$queryRaw`
      SELECT item_id::text AS "itemId", lot_id::text AS "lotId",
             (-sum(qty))::text AS qty, (-sum(value))::text AS value
        FROM stock_movement
       WHERE tenant_id = ${tenantId}::uuid AND ref_id = ${refId}::uuid AND type = 'CONSUME'
       GROUP BY item_id, lot_id
      HAVING sum(qty) <> 0`;
  }

  /** Whether a record used more than there was and nothing has covered it yet. */
  async withoutStock(db: TxClient, tenantId: string, refId: string): Promise<boolean> {
    return (await this.takenBy(db, tenantId, refId)).some((t) => t.lotId === null);
  }

  /** What each of these records took: its cost, and whether some of it is not covered by stock yet. */
  async costsOf(
    db: TxClient,
    tenantId: string,
    refIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly cost: string; readonly short: boolean }>> {
    if (refIds.length === 0) return new Map();
    const rows = await db.$queryRaw<{ refId: string; cost: string; short: boolean }[]>`
      SELECT ref_id::text AS "refId", (-sum(value))::numeric(15, 2)::text AS cost,
             coalesce(sum(qty) FILTER (WHERE lot_id IS NULL), 0) <> 0 AS short
        FROM stock_movement
       WHERE tenant_id = ${tenantId}::uuid AND ref_id = ANY(${[...refIds]}::uuid[]) AND type = 'CONSUME'
       GROUP BY ref_id`;
    return new Map(rows.map(({ refId, ...r }) => [refId, r]));
  }

  /** The lots that do not hold this already. */
  async lotsToChange(
    db: TxClient,
    tenantId: string,
    lots: Correction['lots'],
  ): Promise<{ readonly id: string; readonly qtyRemaining: string }[]> {
    const rows = await db.stockLot.findMany({
      where: { tenantId, id: { in: [...lots.keys()] } },
      select: { id: true, qtyRemaining: true },
      orderBy: { id: 'asc' },
    });
    return rows.flatMap(({ id, qtyRemaining }) => {
      const wanted = lots.get(id);
      return wanted !== undefined && wanted !== qtyRemaining.toFixed(3) ? [{ id, qtyRemaining: wanted }] : [];
    });
  }

  async lot(db: TxClient, tenantId: string, id: string): Promise<LotRow | null> {
    const l = await db.stockLot.findFirst({ where: { tenantId, id }, include: WITH_ITEM });
    return l && toLot(l);
  }

  async addLot(
    db: TxClient,
    lot: {
      readonly id: string;
      readonly tenantId: string;
      readonly farmId: string;
      readonly itemId: string;
      readonly purchaseLineId: string | null;
      readonly qty: string;
      readonly unitCost: string;
      readonly expiryDate: string | null;
      readonly receivedOn: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { qty, expiryDate, receivedOn, ...row } = lot;
    await db.stockLot.create({
      data: {
        ...row,
        qtyIn: qty,
        qtyRemaining: qty,
        expiryDate: expiryDate && toColumn(expiryDate),
        receivedOn: toColumn(receivedOn),
      },
    });
  }

  /** The items of a purchase with the lots it brought in. */
  async lotsOfPurchase(db: TxClient, tenantId: string, purchaseId: string): Promise<Map<string, string[]>> {
    const lots = await db.stockLot.findMany({
      where: { tenantId, purchaseLine: { purchaseId } },
      select: { id: true, itemId: true },
      orderBy: { itemId: 'asc' },
    });
    const byItem = new Map<string, string[]>();
    for (const l of lots) byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l.id]);
    return byItem;
  }

  /**
   * The stock of an item just before these lots came in, and everything since. The caller holds the lock of
   * the balance. It goes back further when a purchase from before was cancelled after them.
   */
  async historySince(
    db: TxClient,
    where: { readonly tenantId: string; readonly farmId: string; readonly itemId: string },
    lotIds: readonly string[],
  ): Promise<History> {
    const { tenantId, farmId, itemId } = where;
    const own = Prisma.sql`tenant_id = ${tenantId}::uuid AND farm_id = ${farmId}::uuid
                           AND item_id = ${itemId}::uuid`;
    const [start] = await db.$queryRaw<{ seq: bigint | null }[]>`
      WITH RECURSIVE lot_life AS (
        SELECT lot_id, min(sync_seq) AS born,
               max(sync_seq) FILTER (WHERE type = 'PURCHASE' AND qty < 0) AS gone
          FROM stock_movement WHERE ${own} AND lot_id IS NOT NULL GROUP BY lot_id
      ), start(seq) AS (
        SELECT min(born) FROM lot_life WHERE lot_id = ANY(${[...lotIds]}::uuid[])
        UNION
        SELECT l.born FROM start s JOIN lot_life l ON l.born < s.seq AND l.gone > s.seq
      )
      SELECT min(seq) AS seq FROM start`;
    const from = start?.seq;
    if (from === null || from === undefined) throw new Error('The lots of a purchase have no movements');
    const since = await db.$queryRaw<Booked[]>`
      SELECT extract(epoch FROM created_at)::text || ':' || xmin::text AS request, type::text AS type,
             ref_type AS "refType", ref_id::text AS "refId", batch_id::text AS "batchId",
             moved_on::text AS "movedOn", reason, lot_id::text AS "lotId", qty::text AS qty,
             unit_cost::text AS "unitCost", value::text AS value
        FROM stock_movement WHERE ${own} AND sync_seq >= ${from}
       ORDER BY sync_seq`;
    const parts = await db.$queryRaw<
      (Omit<Booked, 'request' | 'unitCost'> & { readonly type: 'CONSUME' | 'ADJUST' })[]
    >`
      SELECT max(type::text) AS type, ref_type AS "refType", ref_id::text AS "refId", batch_id::text AS "batchId",
             max(moved_on)::text AS "movedOn", max(reason) AS reason, lot_id::text AS "lotId",
             (-sum(qty))::text AS qty, (-sum(value))::text AS value
        FROM stock_movement
       WHERE ${own} AND sync_seq < ${from} AND type <> 'PURCHASE'
         AND (lot_id IS NULL OR ref_id IN (SELECT ref_id FROM stock_movement WHERE ${own} AND sync_seq >= ${from}))
       GROUP BY ref_type, ref_id, batch_id, lot_id
      HAVING sum(qty) < 0
       ORDER BY min(sync_seq)`;
    // What the lots held then: what came in less what had gone out.
    const lots = await db.$queryRaw<History['lots']>`
      SELECT l.id::text AS id, l.received_on::text AS "receivedOn", m.qty::text AS "qtyRemaining",
             l.unit_cost::text AS "unitCost"
        FROM stock_lot l
        JOIN (SELECT lot_id, sum(qty) AS qty FROM stock_movement
               WHERE ${own} AND sync_seq < ${from} AND lot_id IS NOT NULL GROUP BY lot_id) m ON m.lot_id = l.id
       WHERE l.tenant_id = ${tenantId}::uuid
         AND (m.qty > 0 OR l.id IN (SELECT lot_id FROM stock_movement WHERE ${own} AND ref_id IN
               (SELECT ref_id FROM stock_movement WHERE ${own} AND sync_seq >= ${from})))
       ORDER BY l.received_on, l.created_at, l.id`;
    const [then] = await db.$queryRaw<{ value: string; qtyOnHand: string; avgCost: string }[]>`
      SELECT coalesce(sum(value), 0)::text AS value, coalesce(sum(qty), 0)::text AS "qtyOnHand",
             coalesce((SELECT unit_cost FROM stock_movement WHERE ${own} AND sync_seq < ${from}
                        ORDER BY sync_seq DESC LIMIT 1), 0)::text AS "avgCost"
        FROM stock_movement WHERE ${own} AND sync_seq < ${from}`;
    if (!then) throw new Error('The stock before a purchase was not read');
    return {
      balance: then,
      lots,
      parts: parts.map(({ lotId, qty, value, ...purpose }) => ({ lotId, qty, value, purpose })),
      since,
    };
  }

  /** Writes what changed in an account. New lots must be there already. */
  async saveAccount(
    db: TxClient,
    account: Pick<StockAccount, 'moves' | 'changedLots' | 'balance'>,
    row: {
      readonly tenantId: string;
      readonly farmId: string;
      readonly itemId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { farmId, itemId } = row;
    for (const { id, qtyRemaining } of account.changedLots()) {
      await db.stockLot.update({ where: { id }, data: { qtyRemaining } });
    }
    // One by one: sync_seq keeps the order in which things were used.
    for (const { movedOn, ...move } of account.moves) {
      await db.stockMovement.create({
        data: { ...row, ...move, id: uuid7(row.createdAt.getTime()), movedOn: toColumn(movedOn) },
      });
    }
    await db.stockBalance.update({
      where: { itemId_farmId: { itemId, farmId } },
      data: { ...account.balance() },
    });
  }

  /** Per item: what the running batches of a farm ate of it per day, over their last recorded days. */
  async dailyUse(
    db: TxClient,
    tenantId: string,
    farmId: string,
    days: number,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await db.$queryRaw<{ itemId: string; perDay: string }[]>`
      SELECT m.item_id::text AS "itemId", sum(-m.qty / d.days)::numeric(14, 3)::text AS "perDay"
        FROM batch b
        CROSS JOIN LATERAL (
          SELECT min(record_date) AS since, count(*) AS days
            FROM (SELECT record_date FROM daily_record
                   WHERE batch_id = b.id AND tenant_id = b.tenant_id AND entry_count > 0
                   ORDER BY record_date DESC LIMIT ${days}) r
        ) d
        JOIN stock_movement m ON m.tenant_id = b.tenant_id AND m.batch_id = b.id AND m.type = 'CONSUME'
                             AND m.ref_type = 'DAILY_RECORD' AND m.moved_on >= d.since
       WHERE b.tenant_id = ${tenantId}::uuid AND b.farm_id = ${farmId}::uuid
         AND b.status = 'ACTIVE' AND b.deleted_at IS NULL
       GROUP BY m.item_id
      HAVING sum(-m.qty / d.days) > 0`;
    return new Map(rows.map((r) => [r.itemId, r.perDay]));
  }

  async farmIds(db: TxClient, tenantId: string): Promise<string[]> {
    const rows = await db.stockBalance.findMany({
      where: { tenantId, farm: { deletedAt: null } },
      distinct: ['farmId'],
      select: { farmId: true },
      orderBy: { farmId: 'asc' },
    });
    return rows.map((r) => r.farmId);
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
      orderBy: OLDEST_FIRST,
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
