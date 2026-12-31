import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext, testMobile } from './factories';
import { insertRow } from './sql';

/** B28 tables beyond plain tenant isolation: value checks, and what may still change once it is written. */
const TENANT = uuid7();

describe('Sales tables (B28) as khamar_app', () => {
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
    ['buyer', { mobile: '01711000000' }, /buyer_mobile_check/],
    ['buyer', { opening_balance: '-1' }, /buyer_opening_check/],
    ['sale', { net_amount: '127901' }, /sale_amounts_check/],
    ['sale', { deduction_total: '129601', net_amount: '-1' }, /sale_amounts_check/],
    ['sale', { unit_price: '0' }, /sale_amounts_check/],
    ['sale', { qty_units: 0 }, /sale_amounts_check/],
    ['sale', { due: '127899' }, /sale_paid_check/],
    ['sale', { paid: '-1', due: '127901' }, /sale_paid_check/],
    ['sale', { qty_units: null }, /sale_measure_check/],
    ['sale', { settlement_weight_kg: null }, /sale_measure_check/],
    ['sale', { product_type: 'EGG', pricing_unit: 'PER_DOZEN', qty_units: null }, /sale_measure_check/],
    ['sale', { product_type: 'LITTER', settlement_weight_kg: null }, /sale_measure_check/],
    ['sale', { withdrawal_override_reason: 'x' }, /sale_override_check/],
    ['sale', { cancel_reason: 'x' }, /sale_cancel_check/],
    ['sale_deduction', { amount: '0' }, /sale_deduction_amount_check/],
    ['payment', { amount: '0', unallocated: '0' }, /payment_amounts_check/],
    ['payment', { unallocated: '50000.01' }, /payment_amounts_check/],
    ['payment', { buyer_id: null }, /payment_party_check/],
    ['payment', { party_type: 'SUPPLIER' }, /payment_party_check/],
    ['payment', { cancel_reason: 'x' }, /payment_cancel_check/],
    ['payment_allocation', { amount: '0' }, /payment_allocation_target_check/],
    ['payment_allocation', { target_type: 'SALE' }, /payment_allocation_target_check/],
  ])('refuses %s %j', async (table, over, constraint) => {
    await expect(insert(table, over)).rejects.toThrow(constraint);
  });

  it.each(['sale_deduction', 'payment_allocation'])('keeps %s append-only', async (table) => {
    const id = await insert(table);
    expect(await exec(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).toBe(0);
    for (const sql of [`UPDATE ${table} SET id = id`, `DELETE FROM ${table}`]) {
      await expect(admin.$executeRawUnsafe(`${sql} WHERE id = $1::uuid`, id)).rejects.toThrow(/APPEND_ONLY/);
    }
  });

  const cancel = (table: string, id: string) =>
    insertUser().then((user) =>
      exec(
        `UPDATE ${table} SET ${table === 'sale' ? 'paid = 0, due = 0' : 'unallocated = 0'},
           cancelled_at = now(), cancelled_by = $2::uuid, cancel_reason = 'x' WHERE id = $1::uuid`,
        id,
        user,
      ),
    );
  const insertUser = (): Promise<string> =>
    insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });

  it.each([
    ['sale', 'paid = 900, due = 127000', "unit_price = '1'", 'sale_date = sale_date + 1'],
    ['payment', 'unallocated = 1', "amount = '60000'", 'paid_on = paid_on + 1'],
  ])('lets only the settlement of a %s change, until it is cancelled', async (table, free, ...fixed) => {
    const id = await insert(table);
    const set = (values: string) => exec(`UPDATE ${table} SET ${values} WHERE id = $1::uuid`, id);
    expect(await set(free)).toBe(1);
    for (const values of fixed) await expect(set(values)).rejects.toThrow(/APPEND_ONLY/);
    expect(await cancel(table, id)).toBe(1);
    await expect(set(free)).rejects.toThrow(/APPEND_ONLY/);
    expect(await exec(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).toBe(0);
    await expect(admin.$executeRawUnsafe(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).rejects.toThrow(
      /APPEND_ONLY/,
    );
  });

  it('moves a buyer in the change feed, field by field', async () => {
    const id = await insert('buyer');
    const before = await admin.buyer.findUniqueOrThrow({ where: { id } });
    await exec("UPDATE buyer SET address = 'গাজীপুর' WHERE id = $1::uuid", id);
    const after = await admin.buyer.findUniqueOrThrow({ where: { id } });
    expect(after.version).toBe(before.version + 1);
    expect(after.syncSeq > before.syncSeq).toBe(true);
    expect(after.fieldVersions).toMatchObject({ address: after.version });
  });

  it('refuses a sale to a buyer of another tenant', async () => {
    const other = uuid7();
    await insertRow(admin, 'tenant', { id: other, type: 'FARM', name: 'Other' });
    const buyer = await insertRow(admin, 'buyer', {
      id: uuid7(),
      tenant_id: other,
      type: 'RETAIL',
      name: 'x',
      created_by: await insertUser(),
    });
    await expect(insert('sale', { buyer_id: buyer })).rejects.toThrow(/sale_tenant_id_buyer_id_fkey/);
  });
});
