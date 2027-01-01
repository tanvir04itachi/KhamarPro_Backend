import { Injectable } from '@nestjs/common';
import { type ItemCategory } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type BatchCosts, type CostOf, type CreditGoods } from '../domain/profit';

type CostRow =
  (CostOf<ItemCategory> & { readonly source: 'GOODS' }) | (CostOf & { readonly source: 'EXPENSE' | 'SHARE' });

/** What a batch cost, by category. Runs in the caller's RLS context. */
@Injectable()
export class ProfitRepository {
  async costs(
    db: TxClient,
    tenantId: string,
    batchId: string,
  ): Promise<Pick<BatchCosts, 'goods' | 'expenses' | 'shares'>> {
    // What went out of the stock has a negative value. A share without an expense is fuel of a power cut.
    const rows = await db.$queryRaw<CostRow[]>`
      SELECT 'GOODS' AS source, i.category::text AS category, (-SUM(m.value))::text AS amount
        FROM stock_movement m
        JOIN inventory_item i ON i.tenant_id = m.tenant_id AND i.id = m.item_id
       WHERE m.tenant_id = ${tenantId}::uuid AND m.batch_id = ${batchId}::uuid AND m.type = 'CONSUME'
       GROUP BY i.category
      UNION ALL
      SELECT 'EXPENSE', category::text, SUM(amount)::text
        FROM expense
       WHERE tenant_id = ${tenantId}::uuid AND batch_id = ${batchId}::uuid AND cancelled_at IS NULL
       GROUP BY category
      UNION ALL
      SELECT 'SHARE', COALESCE(e.category::text, 'FUEL'), SUM(a.amount)::text
        FROM expense_allocation a
        LEFT JOIN expense e ON e.tenant_id = a.tenant_id AND e.id = a.expense_id
       WHERE a.tenant_id = ${tenantId}::uuid AND a.batch_id = ${batchId}::uuid
       GROUP BY COALESCE(e.category::text, 'FUEL')`;
    const of = (source: 'EXPENSE' | 'SHARE'): CostOf[] =>
      rows.flatMap((r) => (r.source === source ? [{ category: r.category, amount: r.amount }] : []));
    return {
      goods: rows.flatMap((r) => (r.source === 'GOODS' ? [{ category: r.category, amount: r.amount }] : [])),
      expenses: of('EXPENSE'),
      shares: of('SHARE'),
    };
  }

  /** The goods the batch used of purchases that have a cash price, by the lots they came from. */
  async creditGoods(db: TxClient, tenantId: string, batchId: string): Promise<CreditGoods[]> {
    return db.$queryRaw<CreditGoods[]>`
      SELECT (-SUM(m.qty))::text AS qty,
             (l.unit_price * l.qty / l.qty_base)::text AS "creditPrice",
             (l.cash_unit_price * l.qty / l.qty_base)::text AS "cashPrice"
        FROM stock_movement m
        JOIN stock_lot s ON s.tenant_id = m.tenant_id AND s.id = m.lot_id
        JOIN purchase_line l ON l.tenant_id = s.tenant_id AND l.id = s.purchase_line_id
       WHERE m.tenant_id = ${tenantId}::uuid AND m.batch_id = ${batchId}::uuid AND m.type = 'CONSUME'
         AND l.cash_unit_price IS NOT NULL
       GROUP BY l.id, l.unit_price, l.cash_unit_price, l.qty, l.qty_base
      HAVING SUM(m.qty) <> 0`;
  }
}
