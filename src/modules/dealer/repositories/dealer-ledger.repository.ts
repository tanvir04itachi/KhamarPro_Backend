import { Injectable } from '@nestjs/common';
import { type DisputeResolution, type DisputeStatus, Prisma } from '@prisma/client';
import { type DealerLedgerType } from '@khamarpro/shared';

import { type TxClient } from '../../../infrastructure/prisma';
import { type FeedRange, inTwoPartyFeedRange } from '../../sync';
import { fromColumn, toColumn } from '../../payments';
import { type BuybackDetails, type EntryData, lineTotal } from '../domain/ledger.rules';
import { type LedgerPosition } from '../domain/ledger-position';

const WITH_DETAILS = {
  lines: { orderBy: { lineNo: 'asc' } },
  disputes: { orderBy: [{ raisedAt: 'desc' }, { id: 'desc' }] },
  reversal: { select: { id: true } },
  replaces: { select: { buyback: true } },
} satisfies Prisma.DealerLedgerEntryInclude;
type EntryRecord = Prisma.DealerLedgerEntryGetPayload<{ include: typeof WITH_DETAILS }>;

export interface DisputeRow {
  readonly id: string;
  readonly note: string;
  readonly raisedAt: Date;
  readonly resolution: DisputeResolution | null;
  readonly resolutionNote: string | null;
  readonly resolvedAt: Date | null;
}

export interface EntryRow {
  readonly id: string;
  readonly linkId: string;
  readonly dealerTenantId: string;
  readonly farmerTenantId: string;
  readonly data: Omit<EntryData, 'type'> & { readonly type: DealerLedgerType };
  readonly balanceEffect: string;
  readonly reversalOfId: string | null;
  readonly reversedById: string | null;
  readonly replacesId: string | null;
  /** What the farm had weighed, of a buy-back that took the place of the farm's line. */
  readonly farmWeightKg: string | null;
  readonly disputeStatus: DisputeStatus;
  readonly disputes: readonly DisputeRow[];
  readonly createdBy: string;
  readonly createdByTenantId: string;
  readonly version: number;
  readonly createdAt: Date;
}

const toDetails = (json: Prisma.JsonValue): BuybackDetails | null => json as unknown as BuybackDetails | null;

const toRow = (e: EntryRecord): EntryRow => ({
  id: e.id,
  linkId: e.linkId,
  dealerTenantId: e.dealerTenantId,
  farmerTenantId: e.farmerTenantId,
  data: {
    type: e.type,
    entryDate: fromColumn(e.entryDate),
    batchId: e.batchId,
    amount: e.amount.toFixed(2),
    note: e.note,
    repayment: e.repayment,
    dueDate: e.dueDate && fromColumn(e.dueDate),
    lines: e.lines.map((l) => ({
      itemName: l.itemName,
      qty: l.qty.toFixed(3),
      unit: l.unit,
      creditPrice: l.creditPrice.toFixed(2),
      cashPrice: l.cashPrice?.toFixed(2) ?? null,
    })),
    buyback: toDetails(e.buyback),
  },
  balanceEffect: e.balanceEffect.toFixed(2),
  reversalOfId: e.reversalOfId,
  reversedById: e.reversal?.id ?? null,
  replacesId: e.replacesId,
  farmWeightKg: (e.replaces && toDetails(e.replaces.buyback)?.weightKg) ?? null,
  disputeStatus: e.disputeStatus,
  disputes: e.disputes,
  createdBy: e.createdBy,
  createdByTenantId: e.createdByTenantId,
  version: e.version,
  createdAt: e.createdAt,
});

export interface NewEntry {
  readonly id: string;
  readonly linkId: string;
  readonly dealerTenantId: string;
  readonly farmerTenantId: string;
  readonly data: EntryRow['data'];
  readonly reversalOfId?: string;
  readonly replacesId?: string | null;
  readonly createdBy: string;
  readonly createdByTenantId: string;
  readonly createdAt: Date;
}

export interface AccountTotals {
  readonly balance: string;
  readonly openDisputes: number;
  /** Of the goods with a known cash price, in live lines: what they cost on credit and would in cash. */
  readonly onCredit: string;
  readonly inCash: string;
}

const ofTenant = (tenantId: string) => ({
  OR: [{ dealerTenantId: tenantId }, { farmerTenantId: tenantId }],
});

/** dealer_ledger_entry with its lines and disputes. Runs in the caller's RLS context. */
@Injectable()
export class DealerLedgerRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<EntryRow | null> {
    const e = await db.dealerLedgerEntry.findFirst({
      where: { id, ...ofTenant(tenantId) },
      include: WITH_DETAILS,
    });
    return e && toRow(e);
  }

  /** balance_effect is worked out by the database. */
  async create(db: TxClient, entry: NewEntry, lineIds: readonly string[]): Promise<void> {
    const { data, ...row } = entry;
    const { lines, buyback, entryDate, dueDate, ...values } = data;
    await db.dealerLedgerEntry.create({
      data: {
        ...row,
        ...values,
        entryDate: toColumn(entryDate),
        dueDate: dueDate && toColumn(dueDate),
        buyback: buyback ? (buyback as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      },
    });
    if (lines.length === 0) return;
    await db.dealerLedgerLine.createMany({
      data: lines.map((l, i) => ({
        ...l,
        id: lineIds[i] ?? '',
        entryId: row.id,
        lineNo: i + 1,
        lineTotal: lineTotal(l),
      })),
    });
  }

  /** What the farmers owe, by link; a link without lines is left out. */
  async balances(db: TxClient, linkIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    if (linkIds.length === 0) return new Map();
    const rows = await db.dealerLedgerEntry.groupBy({
      by: ['linkId'],
      where: { linkId: { in: [...linkIds] } },
      _sum: { balanceEffect: true },
    });
    return new Map(rows.map((r) => [r.linkId, r._sum.balanceEffect?.toFixed(2) ?? '0.00']));
  }

  async totals(db: TxClient, linkId: string): Promise<AccountTotals> {
    const [row] = await db.$queryRaw<
      {
        balance: Prisma.Decimal;
        disputes: number;
        on_credit: Prisma.Decimal;
        in_cash: Prisma.Decimal;
      }[]
    >`
      SELECT COALESCE(sum(e.balance_effect), 0) AS balance,
             count(*) FILTER (WHERE e.dispute_status = 'OPEN')::int AS disputes,
             COALESCE(sum(g.on_credit), 0) AS on_credit, COALESCE(sum(g.in_cash), 0) AS in_cash
        FROM dealer_ledger_entry e
        LEFT JOIN LATERAL (
          SELECT sum(l.qty * l.credit_price) AS on_credit, sum(l.qty * l.cash_price) AS in_cash
            FROM dealer_ledger_line l
           WHERE l.entry_id = e.id AND l.cash_price IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM dealer_ledger_entry r
                              WHERE r.link_id = e.link_id AND r.reversal_of = e.id)
        ) g ON e.type = 'CREDIT_SUPPLY'
       WHERE e.link_id = ${linkId}::uuid`;
    return {
      balance: row?.balance.toFixed(2) ?? '0.00',
      openDisputes: row?.disputes ?? 0,
      onCredit: row?.on_credit.toString() ?? '0',
      inCash: row?.in_cash.toString() ?? '0',
    };
  }

  /** What was owed before a day. */
  async balanceBefore(db: TxClient, linkId: string, day: string): Promise<string> {
    const { _sum } = await db.dealerLedgerEntry.aggregate({
      where: { linkId, entryDate: { lt: toColumn(day) } },
      _sum: { balanceEffect: true },
    });
    return _sum.balanceEffect?.toFixed(2) ?? '0.00';
  }

  /** Newest first with the balance after each line. Returns one line more than `limit`. */
  async page(
    db: TxClient,
    filter: { readonly linkId: string; readonly from: string | undefined; readonly to: string | undefined },
    limit: number,
    after: LedgerPosition | null,
  ): Promise<{ readonly entry: EntryRow; readonly balanceAfter: string }[]> {
    const { linkId, from, to } = filter;
    const before = after
      ? Prisma.sql`AND (entry_date, created_at, id)
                     < (${toColumn(after.day)}::date, ${after.createdAt}::timestamptz, ${after.id}::uuid)`
      : Prisma.empty;
    const rows = await db.$queryRaw<{ id: string; balance: Prisma.Decimal }[]>`
      SELECT id, balance FROM (
        SELECT id, entry_date, created_at,
               sum(balance_effect) OVER (ORDER BY entry_date, created_at, id) AS balance
          FROM dealer_ledger_entry WHERE link_id = ${linkId}::uuid) l
       WHERE (${from ?? null}::date IS NULL OR entry_date >= ${from ?? null}::date)
         AND (${to ?? null}::date IS NULL OR entry_date <= ${to ?? null}::date) ${before}
       ORDER BY entry_date DESC, created_at DESC, id DESC LIMIT ${limit + 1}`;
    const entries = await db.dealerLedgerEntry.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      include: WITH_DETAILS,
    });
    const byId = new Map(entries.map((e) => [e.id, toRow(e)]));
    return rows.flatMap(({ id, balance }) => {
      const entry = byId.get(id);
      return entry ? [{ entry, balanceAfter: balance.toFixed(2) }] : [];
    });
  }

  /**
   * Live buy-backs that `writtenBy` put down on a day for a batch, or for none, and that the other side has
   * no line for yet. In the context of the farm, those behind one of its sales are left out.
   */
  async unmatchedBuybacks(
    db: TxClient,
    of: {
      readonly linkId: string;
      readonly writtenBy: string;
      readonly entryDate: string;
      readonly batchId: string | null;
    },
  ): Promise<EntryRow[]> {
    const { linkId, writtenBy, entryDate, batchId } = of;
    const noSale = { sales: { none: { cancelledAt: null } } } satisfies Prisma.DealerLedgerEntryWhereInput;
    const rows = await db.dealerLedgerEntry.findMany({
      where: {
        linkId,
        type: 'BUYBACK',
        createdByTenantId: writtenBy,
        entryDate: toColumn(entryDate),
        reversal: null,
        replacedBy: null,
        AND: [
          noSale,
          { OR: [{ replacesId: null }, { replaces: noSale }] },
          batchId ? { OR: [{ batchId }, { batchId: null }] } : {},
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: WITH_DETAILS,
    });
    return rows.map(toRow);
  }

  async hasLiveSale(db: TxClient, entryId: string): Promise<boolean> {
    return (await db.sale.count({ where: { dealerEntryId: entryId, cancelledAt: null } })) > 0;
  }

  async raiseDispute(
    db: TxClient,
    dispute: {
      readonly id: string;
      readonly entryId: string;
      readonly raisedByTenantId: string;
      readonly raisedBy: string;
      readonly note: string;
      readonly raisedAt: Date;
    },
  ): Promise<void> {
    await db.ledgerDispute.create({ data: dispute });
  }

  async resolveDispute(
    db: TxClient,
    id: string,
    by: {
      readonly resolution: DisputeResolution;
      readonly resolutionNote: string;
      readonly resolvedBy: string;
      readonly resolvedAt: Date;
    },
  ): Promise<void> {
    await db.ledgerDispute.update({ where: { id }, data: by });
  }

  async changes(
    db: TxClient,
    range: FeedRange,
  ): Promise<{ readonly seq: bigint; readonly entry: EntryRow }[]> {
    const rows = await db.dealerLedgerEntry.findMany({
      where: inTwoPartyFeedRange(range),
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_DETAILS,
    });
    return rows.map((e) => ({ seq: e.syncSeq, entry: toRow(e) }));
  }
}
