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

/** B29 tables and columns beyond plain tenant isolation: value checks, and what may still change. */
const TENANT = uuid7();

describe('Finance tables (B29) as khamar_app', () => {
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

  const USER = uuid7();
  const withUser = async (values: Record<string, unknown>): Promise<Record<string, unknown>> => {
    await admin.$executeRaw`
      INSERT INTO app_user (id, mobile) VALUES (${USER}::uuid, ${testMobile()}) ON CONFLICT (id) DO NOTHING`;
    return values;
  };
  const CANCELLED = { cancelled_at: new Date(), cancelled_by: USER, cancel_reason: 'x' };

  it.each([
    ['expense', { amount: '0' }, /expense_amount_check/],
    ['expense', { allocation_rule: 'DIRECT' }, /expense_target_check/],
    ['expense', { period_to: null }, /expense_target_check/],
    ['expense', { period_to: '2026-11-30' }, /expense_target_check/],
    ['expense', { cancel_reason: 'x' }, /expense_cancel_check/],
    ['expense_allocation', { amount: '-1' }, /expense_allocation_source_check/],
    ['expense_allocation', { weight: '0' }, /expense_allocation_source_check/],
    ['expense_allocation', { expense_id: null }, /expense_allocation_source_check/],
    ['allocation_rule', { rule: 'DIRECT' }, /allocation_rule_shared_check/],
    ['purchase', { ...CANCELLED }, /purchase_amounts_check/],
    ['payment', { party_type: 'SUPPLIER', buyer_id: null }, /payment_party_check/],
    ['payment_allocation', { target_type: 'PURCHASE' }, /payment_allocation_target_check/],
  ])('refuses %s %j', async (table, over, constraint) => {
    await expect(insert(table, await withUser(over))).rejects.toThrow(constraint);
  });

  it.each([
    ['expense', null, ["amount = '1'", "allocation_rule = 'AREA'", "period_to = '2027-01-31'"], ''],
    [
      'purchase',
      "paid = 500, due = 150000, payment_status = 'PARTIAL'",
      ['total = 1, due = 1', 'due_date = NULL', 'purchase_date = purchase_date - 1'],
      'paid = 0, due = 0,',
    ],
  ])('keeps %s as it was written, until it is cancelled', async (table, free, fixed, zero) => {
    const id = await insert(table);
    const set = (values: string) => exec(`UPDATE ${table} SET ${values} WHERE id = $1::uuid`, id);
    if (free) expect(await set(free)).toBe(1);
    for (const values of fixed) await expect(set(values)).rejects.toThrow(/APPEND_ONLY/);
    await withUser({});
    expect(
      await set(`${zero} cancelled_at = now(), cancelled_by = '${USER}'::uuid, cancel_reason = 'x'`),
    ).toBe(1);
    await expect(set("cancel_reason = 'y'")).rejects.toThrow(/APPEND_ONLY/);
    expect(await exec(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).toBe(0);
    await expect(admin.$executeRawUnsafe(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).rejects.toThrow(
      /APPEND_ONLY/,
    );
  });

  it('lets the shares of a cost and a chosen rule go', async () => {
    const id = await insert('expense_allocation');
    expect(await exec('DELETE FROM expense_allocation WHERE id = $1::uuid', id)).toBe(1);
    await tenantDb.run(A, async (tx) => {
      await insertRow(tx, 'allocation_rule', {
        tenant_id: TENANT,
        category: 'LEASE',
        rule: 'AREA',
        updated_by: USER,
      });
      expect(await tx.allocationRuleSetting.deleteMany({ where: { category: 'LEASE' } })).toEqual({
        count: 1,
      });
    });
  });

  it('keeps the costs at closing (B30); only the share of the common costs comes later, once', async () => {
    const id = await insert('batch_closing_cost');
    const set = (values: string) =>
      exec(`UPDATE batch_closing_cost SET ${values} WHERE batch_id = $1::uuid`, id);
    await expect(set('feed_cost = 1')).rejects.toThrow(/APPEND_ONLY/);
    await expect(set('feed_cost = 1, overhead_cost = 5')).rejects.toThrow(/APPEND_ONLY/);
    expect(await set('overhead_cost = 5')).toBe(1);
    for (const values of ['overhead_cost = 6', 'overhead_cost = NULL']) {
      await expect(set(values)).rejects.toThrow(/APPEND_ONLY/);
    }
    expect(await exec('DELETE FROM batch_closing_cost WHERE batch_id = $1::uuid', id)).toBe(0);
    await expect(
      admin.$executeRawUnsafe('DELETE FROM batch_closing_cost WHERE batch_id = $1::uuid', id),
    ).rejects.toThrow(/APPEND_ONLY/);
  });

  it('shares a cost with a batch only once', async () => {
    const id = await insert('expense_allocation');
    const first = await admin.expenseAllocation.findUniqueOrThrow({ where: { id } });
    await expect(
      insert('expense_allocation', { expense_id: first.expenseId, batch_id: first.batchId }),
    ).rejects.toThrow(/expense_allocation_tenant_id_expense_id_batch_id_key|Unique constraint/);
  });
});
