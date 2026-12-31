import { Injectable } from '@nestjs/common';
import { type PaymentMethod, Prisma, type ProductType } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { LocalDate } from '../../../shared/money';
import { fromColumn, toColumn } from '../domain/keyset';

/** One buyer, or all of them; `farmIds` null = every farm, and then with the opening balances. */
export interface LedgerScope {
  readonly tenantId: string;
  readonly buyerId: string | null;
  readonly farmIds: readonly string[] | null;
}

/** SALE comes before PAYMENT on the same day: the money is for the goods. */
export interface LinePosition {
  readonly day: string;
  readonly rank: number;
  readonly id: string;
}

export interface LedgerLine extends LinePosition {
  readonly farmId: string;
  readonly productType: ProductType | null;
  readonly qtyUnits: number | null;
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
  method: PaymentMethod | null;
  reference: string | null;
  amount: Prisma.Decimal;
  balance: Prisma.Decimal;
}

/** Reads what buyers owe. Runs in the caller's RLS context. */
@Injectable()
export class LedgerRepository {
  /** Per buyer and day of sale. */
  async openDues(
    db: TxClient,
    { tenantId, buyerId, farmIds }: LedgerScope,
  ): Promise<{ readonly buyerId: string; readonly date: LocalDate; readonly due: string }[]> {
    const rows = await db.sale.groupBy({
      by: ['buyerId', 'saleDate'],
      where: { tenantId, due: { gt: 0 }, ...inFarms(farmIds), ...(buyerId ? { buyerId } : {}) },
      _sum: { due: true },
    });
    return rows.map((r) => ({
      buyerId: r.buyerId,
      date: LocalDate.parse(fromColumn(r.saleDate)),
      due: r._sum.due?.toFixed(2) ?? '0.00',
    }));
  }

  async advances(
    db: TxClient,
    { tenantId, buyerId, farmIds }: LedgerScope,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await db.payment.groupBy({
      by: ['buyerId'],
      where: {
        tenantId,
        unallocated: { gt: 0 },
        ...inFarms(farmIds),
        buyerId: buyerId ?? { not: null },
      },
      _sum: { unallocated: true },
    });
    return new Map(rows.map((r) => [r.buyerId ?? '', r._sum.unallocated?.toFixed(2) ?? '0.00']));
  }

  /** What is left of the opening balances, where something is. */
  async openingDues(
    db: TxClient,
    tenantId: string,
    buyerId: string | null,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await db.$queryRaw<{ id: string; due: Prisma.Decimal }[]>`
      SELECT b.id, b.opening_balance - COALESCE(sum(a.amount), 0) AS due
        FROM buyer b
        LEFT JOIN payment p ON p.tenant_id = b.tenant_id AND p.buyer_id = b.id
        LEFT JOIN payment_allocation a
               ON a.tenant_id = p.tenant_id AND a.payment_id = p.id AND a.target_type = 'OPENING'
       WHERE b.tenant_id = ${tenantId}::uuid AND b.opening_balance > 0
         AND (${buyerId}::uuid IS NULL OR b.id = ${buyerId}::uuid)
       GROUP BY b.id
      HAVING b.opening_balance > COALESCE(sum(a.amount), 0)`;
    return new Map(rows.map((r) => [r.id, r.due.toFixed(2)]));
  }

  /**
   * Newest first with the balance after each line. Returns one line more than `limit`. Limited to some
   * farms, a payment counts without the part that settled the opening balance.
   */
  async lines(
    db: TxClient,
    scope: LedgerScope & { readonly buyerId: string },
    openingBalance: string,
    limit: number,
    after: LinePosition | null,
  ): Promise<LedgerLine[]> {
    const { tenantId, buyerId, farmIds } = scope;
    const farms = farmIds ? Prisma.sql`AND farm_id = ANY(${[...farmIds]}::uuid[])` : Prisma.empty;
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
        SELECT sale_date AS day, 0 AS rank, id, farm_id, product_type::text, qty_units,
               NULL::text AS method, NULL::text AS reference, net_amount AS amount
          FROM sale
         WHERE tenant_id = ${tenantId}::uuid AND buyer_id = ${buyerId}::uuid AND cancelled_at IS NULL ${farms}
        UNION ALL
        SELECT paid_on, 1, id, farm_id, NULL, NULL, method::text, reference, ${forOpening} - amount
          FROM payment p
         WHERE tenant_id = ${tenantId}::uuid AND buyer_id = ${buyerId}::uuid AND cancelled_at IS NULL ${farms}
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
      method: r.method,
      reference: r.reference,
      amount: r.amount.toFixed(2),
      balanceAfter: r.balance.toFixed(2),
    }));
  }
}

const inFarms = (farmIds: readonly string[] | null): { farmId?: { in: string[] } } =>
  farmIds ? { farmId: { in: [...farmIds] } } : {};
