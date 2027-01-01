import { Injectable } from '@nestjs/common';
import { type ExpenseCategory, type PaymentMethod, Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type CASH_LINES } from '../domain/cash-book';

export interface CashRow {
  readonly type: (typeof CASH_LINES)[number];
  readonly id: string;
  readonly date: string;
  readonly recordedAt: Date;
  readonly method: PaymentMethod;
  /** Below zero when it went out. */
  readonly amount: string;
  readonly party: string | null;
  readonly category: ExpenseCategory | null;
  readonly batchId: string | null;
  readonly batchCode: string | null;
  readonly reference: string | null;
}

/**
 * All money of a farm. Cancelled records are left out, and so is what was offset against a dealer account:
 * no money moved. Animals of a batch that is funded with cash, and generator fuel, were paid in cash.
 */
const flows = (tenantId: string, farmId: string): Prisma.Sql => Prisma.sql`
  SELECT CASE WHEN p.direction = 'IN' THEN 'BUYER_PAYMENT' ELSE 'SUPPLIER_PAYMENT' END AS type,
         p.id, p.paid_on AS day, p.created_at AS recorded_at, p.method::text AS method,
         CASE WHEN p.direction = 'IN' THEN p.amount ELSE -p.amount END AS amount,
         COALESCE(b.name, s.name) AS party, NULL AS category, sale.batch_id, p.reference
    FROM payment p
    LEFT JOIN buyer b ON b.tenant_id = p.tenant_id AND b.id = p.buyer_id
    LEFT JOIN supplier s ON s.tenant_id = p.tenant_id AND s.id = p.supplier_id
    LEFT JOIN sale ON sale.tenant_id = p.tenant_id AND sale.id = p.sale_id
   WHERE p.tenant_id = ${tenantId}::uuid AND p.farm_id = ${farmId}::uuid
     AND p.cancelled_at IS NULL AND p.method <> 'DEALER_OFFSET'
  UNION ALL
  SELECT 'EXPENSE', e.id, e.expense_date, e.created_at, e.payment_method::text, -e.amount,
         NULL, e.category::text, e.batch_id, e.reference
    FROM expense e
   WHERE e.tenant_id = ${tenantId}::uuid AND e.farm_id = ${farmId}::uuid
     AND e.cancelled_at IS NULL AND e.payment_method <> 'DEALER_OFFSET'
  UNION ALL
  SELECT 'PLACEMENT', b.id, b.start_date, b.created_at, 'CASH',
         -(b.initial_qty * b.unit_cost + x.amount), s.name, NULL, b.id, NULL
    FROM batch b
    LEFT JOIN supplier s ON s.tenant_id = b.tenant_id AND s.id = b.source_supplier_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM((c ->> 'amount')::numeric), 0) AS amount FROM jsonb_array_elements(b.extra_costs) c) x
   WHERE b.tenant_id = ${tenantId}::uuid AND b.farm_id = ${farmId}::uuid
     AND b.deleted_at IS NULL AND b.funding_type = 'CASH'
     AND b.initial_qty * b.unit_cost + x.amount > 0
  UNION ALL
  SELECT 'FUEL', o.id, (o.start_at AT TIME ZONE 'Asia/Dhaka')::date, o.created_at, 'CASH', -o.fuel_cost,
         NULL, 'FUEL', NULL, NULL
    FROM power_outage o
   WHERE o.tenant_id = ${tenantId}::uuid AND o.farm_id = ${farmId}::uuid AND o.fuel_cost > 0`;

/** What came in and went out of a farm. Runs in the caller's RLS context. */
@Injectable()
export class CashBookRepository {
  /** What each account had before a day, from the first record on. */
  async before(
    db: TxClient,
    tenantId: string,
    farmId: string,
    day: string,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await db.$queryRaw<{ method: string; amount: string }[]>`
      SELECT method, SUM(amount)::numeric(20,2)::text AS amount
        FROM (${flows(tenantId, farmId)}) f
       WHERE day < ${day}::date GROUP BY method`;
    return new Map(rows.map((r) => [r.method, r.amount]));
  }

  /** Oldest first, within a day as they were written down. */
  async between(
    db: TxClient,
    tenantId: string,
    farmId: string,
    from: string,
    to: string,
  ): Promise<CashRow[]> {
    return db.$queryRaw<CashRow[]>`
      SELECT f.type, f.id::text, f.day::text AS date, f.recorded_at AS "recordedAt", f.method,
             f.amount::numeric(20,2)::text AS amount, f.party, f.category,
             f.batch_id::text AS "batchId", b.code AS "batchCode", f.reference
        FROM (${flows(tenantId, farmId)}) f
        LEFT JOIN batch b ON b.tenant_id = ${tenantId}::uuid AND b.id = f.batch_id
       WHERE f.day BETWEEN ${from}::date AND ${to}::date
       ORDER BY f.day, f.recorded_at, f.id, f.type`;
  }
}
