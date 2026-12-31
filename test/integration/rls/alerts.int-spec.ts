import { PrismaClient } from '@prisma/client';

import { SYSTEM_DB, TenantPrismaService } from '../../../src/infrastructure/prisma';
import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { type DbContext } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext } from './factories';
import { insertRow } from './sql';

/** B26 tables beyond plain tenant isolation: one open alert per key, who ended it, what the system sees. */
const TENANT = uuid7();

describe('Alert tables (B26) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let userId: string;
  const A: DbContext = { tenantId: TENANT, userId: null, role: 'OWNER' };

  const insert = (table: string, over: Record<string, unknown> = {}): Promise<string> =>
    tenantDb.run(A, async (tx) => {
      const ctx: RlsFactoryContext = {
        tenantId: TENANT,
        insert: (t, v) => insertRow(tx, t, v),
        insertPlatform: (t, v) => insertRow(admin, t, v),
      };
      return insertRow(tx, table, { tenant_id: TENANT, ...(await RLS_FACTORIES[table]?.(ctx)), ...over });
    });
  const exec = (sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(A, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    await insertRow(admin, 'tenant', { id: TENANT, type: 'FARM', name: 'Tenant' });
    userId = uuid7();
    await insertRow(admin, 'app_user', { id: userId, mobile: '+8801700000026' });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  const AT = '2026-12-11T12:00:00Z';

  it('keeps one unresolved alert per key', async () => {
    const dedupe_key = 'LOW_STOCK:x';
    const first = await insert('alert', { dedupe_key });
    await expect(insert('alert', { dedupe_key })).rejects.toThrow(/Unique|unique|23505/);
    await exec(
      `UPDATE alert SET status = 'RESOLVED', resolution = 'CLEARED', resolved_at = now() WHERE id = $1::uuid`,
      first,
    );
    await insert('alert', { dedupe_key });
  });

  it.each([
    [{ status: 'ACKNOWLEDGED' }, /alert_acknowledged_check/],
    [{ acknowledged_at: AT }, /alert_acknowledged_check/],
    [{ status: 'SNOOZED' }, /alert_snoozed_check/],
    [{ snoozed_until: AT }, /alert_snoozed_check/],
    [{ status: 'RESOLVED' }, /alert_resolved_check/],
    [{ status: 'RESOLVED', resolution: 'CLEARED' }, /alert_resolved_check/],
    [{ status: 'RESOLVED', resolution: 'PERSON', resolved_at: AT }, /alert_resolved_check/],
    [{ resolution: 'CLEARED', resolved_at: AT }, /alert_resolved_check/],
    [
      { status: 'RESOLVED', resolution: 'CLEARED', resolved_at: AT, resolution_note: 'x' },
      /alert_resolved_check/,
    ],
    [{ checklist: {} }, /alert_json_check/],
  ])('refuses an alert with %j', async (over, message) => {
    await expect(insert('alert', over)).rejects.toThrow(message);
  });

  it('takes one that a person handled', async () => {
    await insert('alert', { status: 'ACKNOWLEDGED', acknowledged_by: userId, acknowledged_at: AT });
    const id = await insert('alert', {
      status: 'RESOLVED',
      resolution: 'PERSON',
      resolved_by: userId,
      resolved_at: AT,
      resolution_note: 'x',
    });
    expect(await exec(`UPDATE alert SET resolution_note = 'y' WHERE id = $1::uuid`, id)).toBe(1);
    const [row] = await admin.$queryRawUnsafe<{ version: number; sync_seq: bigint }[]>(
      `SELECT version, sync_seq FROM alert WHERE id = $1::uuid`,
      id,
    );
    expect(row?.version).toBe(2);
    expect(row?.sync_seq).toBeGreaterThan(0n);
  });

  it('cannot be deleted', async () => {
    await insert('alert');
    expect(await exec('DELETE FROM alert')).toBe(0);
  });

  it('checks the scope of an override, and lets it be taken back', async () => {
    await expect(insert('alert_threshold_override', { params: {} })).rejects.toThrow(/params_check/);
    await expect(insert('alert_threshold_override', { scope: 'TENANT' })).rejects.toThrow(/tenant_check/);
    await expect(insert('alert_threshold_override', { scope_id: TENANT })).rejects.toThrow(/tenant_check/);
    const own = { scope: 'TENANT', scope_id: TENANT };
    const id = await insert('alert_threshold_override', own);
    await expect(insert('alert_threshold_override', own)).rejects.toThrow(/Unique|unique|23505/);
    expect(await exec('DELETE FROM alert_threshold_override WHERE id = $1::uuid', id)).toBe(1);
  });

  it('the system finds the tenants, but reads no alerts and changes no tenant', async () => {
    await insert('alert');
    await tenantDb.run(SYSTEM_DB, async (tx) => {
      expect((await tx.tenant.findMany({ select: { id: true } })).map((t) => t.id)).toContain(TENANT);
      expect(await tx.alert.count()).toBe(0);
      expect(await tx.alertThresholdOverride.count()).toBe(0);
      expect((await tx.tenant.updateMany({ data: { name: 'x' } })).count).toBe(0);
    });
  });
});
