import { Injectable } from '@nestjs/common';
import { type PaymentMethod, Prisma, type ProductType } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { LocalDate } from '../../../shared/money';
import { fromColumn, toColumn } from '../domain/keyset';
import { type Party } from '../domain/party';

/** One buyer or supplier, or all of them; `farmIds` null = every farm, and then with the opening balances. */
export interface LedgerScope {
  readonly tenantId: string;
  readonly partyType: Party;
  readonly partyId: string | null;
  readonly farmIds: readonly string[] | null;
}

/** The sale or purchase comes before the payment on the same day: the money is for the goods. */
export interface LinePosition {
  readonly day: string;
  readonly rank: number;
  readonly id: string;
}

export interface LedgerLine extends LinePosition {
  readonly farmId: string;
  readonly productType: ProductType | null;
  readonly qtyUnits: number | null;
  readonly discount: string | null;
  readonly dueDate: string | null;
  readonly method: PaymentMethod | null;
  readonly reference: string | null;
  readonly amount: string;
  readonly balanceAfter: string;
}

interface RawLine {
  day: Date;
  rank: number;
  id: string;
  farm_id: string;
  product_type: ProductType | null;
  qty_units: number | null;
  discount: Prisma.Decimal | null;
  due_date: Date | null;
  method: PaymentMethod | null;
  reference: string | null;
  amount: Prisma.Decimal;
  balance: Prisma.Decimal;
}

/** The tables and columns of a kind of party. Fixed text, never input. */
const SOURCES = {
  BUYER: {
    party: Prisma.raw('buyer'),
    partyId: Prisma.raw('buyer_id'),
    debt: Prisma.raw('sale'),
    day: Prisma.raw('sale_date'),
    dueDate: Prisma.raw('NULL::date'),
    amount: Prisma.raw('net_amount'),
    details: Prisma.raw('product_type::text, qty_units, NULL::numeric AS discount, NULL::date AS due_date'),
  },
  SUPPLIER: {
    party: Prisma.raw('supplier'),
    partyId: Prisma.raw('supplier_id'),
    debt: Prisma.raw('purchase'),
    day: Prisma.raw('purchase_date'),
    dueDate: Prisma.raw('due_date'),
    amount: Prisma.raw('total'),
    details: Prisma.raw('NULL::text AS product_type, NULL::int AS qty_units, discount, due_date'),
  },
} as const satisfies Record<Party, unknown>;

/** Something not paid yet, added up per day and agreed day of payment. */
export interface OpenDue {
  readonly partyId: string;
  readonly date: LocalDate;
  readonly dueDate: LocalDate | null;
  readonly due: string;
}

/** Reads what buyers owe and what is owed to suppliers. Runs in the caller's RLS context. */
@Injectable()
export class LedgerRepository {
  async openDues(db: TxClient, { tenantId, partyType, partyId, farmIds }: LedgerScope): Promise<OpenDue[]> {
    const t = SOURCES[partyType];
    const rows = await db.$queryRaw<{ id: string; day: Date; due_date: Date | null; due: Prisma.Decimal }[]>`
      SELECT ${t.partyId} AS id, ${t.day} AS day, ${t.dueDate} AS due_date, sum(due) AS due
        FROM ${t.debt}
       WHERE tenant_id = ${tenantId}::uuid AND due > 0 ${inFarms(farmIds)}
         AND (${partyId}::uuid IS NULL OR ${t.partyId} = ${partyId}::uuid)
       GROUP BY 1, 2, 3`;
    return rows.map((r) => ({
      partyId: r.id,
      date: LocalDate.parse(fromColumn(r.day)),
      dueDate: r.due_date && LocalDate.parse(fromColumn(r.due_date)),
      due: r.due.toFixed(2),
    }));
  }

  async advances(
    db: TxClient,
    { tenantId, partyType, partyId, farmIds }: LedgerScope,
  ): Promise<ReadonlyMap<string, string>> {
    const t = SOURCES[partyType];
    const rows = await db.$queryRaw<{ id: string; advance: Prisma.Decimal }[]>`
      SELECT ${t.partyId} AS id, sum(unallocated) AS advance
        FROM payment
       WHERE tenant_id = ${tenantId}::uuid AND unallocated > 0 AND ${t.partyId} IS NOT NULL ${inFarms(farmIds)}
         AND (${partyId}::uuid IS NULL OR ${t.partyId} = ${partyId}::uuid)
       GROUP BY 1`;
    return new Map(rows.map((r) => [r.id, r.advance.toFixed(2)]));
  }

  /** What is left of the opening balances, where something is. */
  async openingDues(
    db: TxClient,
    { tenantId, partyType, partyId }: Omit<LedgerScope, 'farmIds'>,
  ): Promise<ReadonlyMap<string, string>> {
    const t = SOURCES[partyType];
    const rows = await db.$queryRaw<{ id: string; due: Prisma.Decimal }[]>`
      SELECT b.id, b.opening_balance - COALESCE(sum(a.amount), 0) AS due
        FROM ${t.party} b
        LEFT JOIN payment p ON p.tenant_id = b.tenant_id AND p.${t.partyId} = b.id
        LEFT JOIN payment_allocation a
               ON a.tenant_id = p.tenant_id AND a.payment_id = p.id AND a.target_type = 'OPENING'
       WHERE b.tenant_id = ${tenantId}::uuid AND b.opening_balance > 0
         AND (${partyId}::uuid IS NULL OR b.id = ${partyId}::uuid)
       GROUP BY b.id
      HAVING b.opening_balance > COALESCE(sum(a.amount), 0)`;
    return new Map(rows.map((r) => [r.id, r.due.toFixed(2)]));
  }

  /** Whatever changes what is owed takes this lock first. False: there is no such buyer or supplier. */
  async lockParty(db: TxClient, tenantId: string, type: Party, id: string): Promise<boolean> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM ${SOURCES[type].party} WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return rows.length > 0;
  }

  /**
   * Newest first with the balance after each line. Returns one line more than `limit`. Limited to some
   * farms, a payment counts without the part that settled the opening balance.
   */
  async lines(
    db: TxClient,
    scope: LedgerScope & { readonly partyId: string },
    openingBalance: string,
    limit: number,
    after: LinePosition | null,
  ): Promise<LedgerLine[]> {
    const { tenantId, partyType, partyId, farmIds } = scope;
    const t = SOURCES[partyType];
    const own = Prisma.sql`tenant_id = ${tenantId}::uuid AND ${t.partyId} = ${partyId}::uuid
                           AND cancelled_at IS NULL ${inFarms(farmIds)}`;
    const forOpening = farmIds
      ? Prisma.sql`COALESCE((SELECT sum(a.amount) FROM payment_allocation a
                              WHERE a.tenant_id = p.tenant_id AND a.payment_id = p.id
                                AND a.target_type = 'OPENING'), 0)`
      : Prisma.sql`0`;
    const before = after
      ? Prisma.sql`WHERE (day, rank, id) < (${toColumn(after.day)}::date, ${after.rank}::int, ${after.id}::uuid)`
      : Prisma.empty;
    const rows = await db.$queryRaw<RawLine[]>`
      WITH entry AS (
        SELECT ${t.day} AS day, 0 AS rank, id, farm_id, ${t.details},
               NULL::text AS method, NULL::text AS reference, ${t.amount} AS amount
          FROM ${t.debt} WHERE ${own}
        UNION ALL
        SELECT paid_on, 1, id, farm_id, NULL, NULL, NULL, NULL, method::text, reference, ${forOpening} - amount
          FROM payment p WHERE ${own}
      ), line AS (
        SELECT *, ${openingBalance}::numeric + sum(amount) OVER (ORDER BY day, rank, id) AS balance
          FROM entry WHERE rank = 0 OR amount <> 0
      )
      SELECT * FROM line ${before} ORDER BY day DESC, rank DESC, id DESC LIMIT ${limit + 1}`;
    return rows.map((r) => ({
      day: fromColumn(r.day),
      rank: r.rank,
      id: r.id,
      farmId: r.farm_id,
      productType: r.product_type,
      qtyUnits: r.qty_units,
      discount: r.discount?.toFixed(2) ?? null,
      dueDate: r.due_date && fromColumn(r.due_date),
      method: r.method,
      reference: r.reference,
      amount: r.amount.toFixed(2),
      balanceAfter: r.balance.toFixed(2),
    }));
  }
}

const inFarms = (farmIds: readonly string[] | null): Prisma.Sql =>
  farmIds ? Prisma.sql`AND farm_id = ANY(${[...farmIds]}::uuid[])` : Prisma.empty;
