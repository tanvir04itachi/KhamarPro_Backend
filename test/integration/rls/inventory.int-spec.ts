import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext } from './factories';
import { insertRow } from './sql';

/** B20 and B21 tables beyond plain tenant isolation: value checks, append-only bills and movements, the feed. */
const TENANT = uuid7();

describe('Stock tables (B20, B21) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  const A: DbContext = { tenantId: TENANT, userId: null, role: 'OWNER' };

  /** Inserts the valid factory row with some values changed. */
  const insert = (table: string, over: Record<string, unknown> = {}): Promise<string> =>
    tenantDb.run(A, async (tx) => {
      const ctx: RlsFactoryContext = {
        tenantId: TENANT,
        insert: (t, v) => insertRow(tx, t, v),
        insertPlatform: (t, v) => insertRow(admin, t, v),
      };
      const row = await RLS_FACTORIES[table]?.(ctx);
      return insertRow(tx, table, { tenant_id: TENANT, ...row, ...over });
    });
  const exec = (sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(A, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    await insertRow(admin, 'tenant', { id: TENANT, type: 'FARM', name: 'Tenant' });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it.each([
    ['supplier', { mobile: '01711000000' }, /supplier_mobile_check/],
    ['supplier', { opening_balance: '-1' }, /supplier_opening_check/],
    ['inventory_item', { pack_size_kg: '0' }, /inventory_item_pack_check/],
    ['inventory_item', { base_unit: 'L' }, /inventory_item_pack_check/],
    ['inventory_item', { doses_per_vial: 1000 }, /inventory_item_pack_check/],
    ['inventory_item', { withdrawal_days: -1 }, /inventory_item_days_check/],
    ['purchase', { total: '150501' }, /purchase_amounts_check/],
    ['purchase', { discount: '-1' }, /purchase_amounts_check/],
    ['purchase', { payment_status: 'PAID' }, /purchase_payment_check/],
    ['purchase', { payment_method: null }, /purchase_payment_check/],
    ['purchase', { due_date: '2026-12-01' }, /purchase_payment_check/],
    ['purchase_line', { qty_base: '0' }, /purchase_line_amounts_check/],
    ['purchase_line', { unit_price: '-1' }, /purchase_line_amounts_check/],
    ['stock_lot', { qty_remaining: '-0.001' }, /stock_lot_amounts_check/],
    ['stock_lot', { qty_remaining: '1250.001' }, /stock_lot_amounts_check/],
    ['stock_movement', { qty: '0' }, /stock_movement_amounts_check/],
    ['stock_balance', { avg_cost: '-1' }, /stock_balance_cost_check/],
    ['stock_adjustment', { qty: '0', reason: 'COUNT' }, /stock_adjustment_qty_check/],
    ['stock_adjustment', { qty: '1' }, /stock_adjustment_qty_check/],
    ['stock_adjustment', { status: 'APPROVED' }, /stock_adjustment_decision_check/],
    ['stock_adjustment', { decided_at: '2026-12-02T00:00:00Z' }, /stock_adjustment_decision_check/],
  ])('refuses %s %j', async (table, over, constraint) => {
    await expect(insert(table, over)).rejects.toThrow(constraint);
  });

  it.each(['purchase', 'purchase_line', 'stock_movement'])('keeps %s append-only', async (table) => {
    const id = await insert(table);
    expect(await exec(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).toBe(0);
    for (const sql of [`UPDATE ${table} SET id = id`, `DELETE FROM ${table}`]) {
      await expect(admin.$executeRawUnsafe(`${sql} WHERE id = $1::uuid`, id)).rejects.toThrow(/APPEND_ONLY/);
    }
  });

  it('never hard-deletes an adjustment', async () => {
    const id = await insert('stock_adjustment');
    expect(await exec("UPDATE stock_adjustment SET note = 'y' WHERE id = $1::uuid", id)).toBe(1);
    expect(await exec('DELETE FROM stock_adjustment WHERE id = $1::uuid', id)).toBe(0);
  });

  it('never hard-deletes a lot and moves its change feed', async () => {
    const id = await insert('stock_lot');
    const read = () => admin.stockLot.findUniqueOrThrow({ where: { id } });
    const before = await read();
    await exec('UPDATE stock_lot SET qty_remaining = 1 WHERE id = $1::uuid', id);
    const after = await read();
    expect(after.version).toBe(before.version + 1);
    expect(after.syncSeq > before.syncSeq).toBe(true);
    expect(await exec('DELETE FROM stock_lot WHERE id = $1::uuid', id)).toBe(0);
  });
});
