import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext, testMobile } from './factories';
import { insertRow } from './sql';

/**
 * Consents in the database (B32; BR-10, NFR-SEC-10, AC-17), as khamar_app. A partner reads the consented_*
 * views and nothing of the tables behind them.
 */
const FARMER = uuid7();
const OTHER_FARMER = uuid7();
const DEALER = uuid7();
const OTHER_DEALER = uuid7();
const VIEW_OF_SCOPE: Readonly<Record<string, readonly string[]>> = {
  BATCH_STATUS: ['consented_batch'],
  MORTALITY: ['consented_mortality', 'consented_batch_mortality'],
  ALERTS: ['consented_alert'],
  DAILY_RECORDS: ['consented_daily_record'],
  HEALTH: ['consented_health_event', 'consented_schedule_task'],
};
const VIEWS = Object.values(VIEW_OF_SCOPE).flat();
const SHARED_TABLES = [
  'farm',
  'unit',
  'batch',
  'batch_kpi',
  'daily_record',
  'alert',
  'health_event',
  'schedule_task',
];

describe('consents (RLS)', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let user: string;
  let consentId: string;

  const as = <T>(tenantId: string, fn: (tx: Parameters<typeof insertRow>[0]) => Promise<T>): Promise<T> =>
    tenantDb.run({ tenantId, userId: user, role: null }, fn);
  const count = (tenantId: string, table: string): Promise<number> =>
    as(tenantId, async (tx) => {
      const rows = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}"`);
      return rows[0]?.n ?? -1;
    });
  const visible = async (tenantId: string): Promise<string[]> => {
    const seen: string[] = [];
    for (const view of VIEWS) if ((await count(tenantId, view)) > 0) seen.push(view);
    return seen;
  };
  const run = (tenantId: string, sql: string, ...values: unknown[]): Promise<unknown> =>
    as(tenantId, (tx) => tx.$queryRawUnsafe(sql, ...values));
  const consentRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: uuid7(),
    tenant_id: FARMER,
    grantee_tenant_id: DEALER,
    grantee_type: 'DEALER',
    scopes: Object.keys(VIEW_OF_SCOPE),
    all_farms: true,
    consent_method: 'ON_SCREEN',
    granted_by: user,
    granted_at: new Date(),
    ...over,
  });
  const requestRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: uuid7(),
    tenant_id: FARMER,
    requester_tenant_id: DEALER,
    requested_scopes: ['BATCH_STATUS'],
    requested_by: user,
    created_at: new Date(),
    ...over,
  });

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    for (const [id, type] of [
      [FARMER, 'FARM'],
      [OTHER_FARMER, 'FARM'],
      [DEALER, 'DEALER'],
      [OTHER_DEALER, 'DEALER'],
    ] as const) {
      await insertRow(admin, 'tenant', { id, type, name: type });
    }
    user = await insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });
    // One row of every shared table for both farmers, so a leak between farms would show.
    for (const tenantId of [FARMER, OTHER_FARMER]) {
      const ctx: RlsFactoryContext = {
        tenantId,
        insert: (t, v) => insertRow(admin, t, v),
        insertPlatform: (t, v) => insertRow(admin, t, v),
      };
      for (const table of ['batch_kpi', 'daily_record', 'alert', 'health_event', 'schedule_task']) {
        const row = await RLS_FACTORIES[table]?.(ctx);
        await insertRow(admin, table, { tenant_id: tenantId, ...row });
      }
    }
    consentId = await as(FARMER, (tx) => insertRow(tx, 'consent', consentRow()));
  }, 120_000);

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  const setConsent = (sql: string): Promise<unknown> =>
    run(FARMER, `UPDATE consent SET ${sql} WHERE id = $1::uuid`, consentId);
  const ALL = `scopes = ARRAY['BATCH_STATUS','MORTALITY','ALERTS','DAILY_RECORDS','HEALTH']`;

  it('shows the views to the partner only, and only the farm that shares', async () => {
    expect(await visible(DEALER)).toEqual(VIEWS);
    expect(await visible(OTHER_DEALER)).toEqual([]);
    expect(await visible(FARMER)).toEqual([]);
    for (const view of VIEWS) {
      const rows = await as(DEALER, (tx) =>
        tx.$queryRawUnsafe<{ t: string }[]>(`SELECT DISTINCT tenant_id::text AS t FROM "${view}"`),
      );
      expect([view, rows]).toEqual([view, [{ t: FARMER }]]);
    }
  });

  it('opens no table of the farm, so costs stay hidden whatever is shared', async () => {
    await setConsent(`scopes = scopes || ARRAY['PROFIT']`);
    for (const table of SHARED_TABLES) expect([table, await count(DEALER, table)]).toEqual([table, 0]);
    const columns = await admin.$queryRawUnsafe<{ name: string }[]>(
      `SELECT DISTINCT column_name::text AS name FROM information_schema.columns WHERE table_name LIKE 'consented_%'`,
    );
    expect(columns.map((c) => c.name).filter((n) => /cost|price|profit|amount|paid|due$/.test(n))).toEqual(
      [],
    );
    await setConsent(ALL);
  });

  it.each(Object.entries(VIEW_OF_SCOPE))('%s opens its own views and no other', async (scope, views) => {
    await setConsent(`scopes = ARRAY['${scope}']`);
    expect(await visible(DEALER)).toEqual(views);
    await setConsent(ALL);
  });

  it('keeps to the chosen farms', async () => {
    const farms = await admin.$queryRawUnsafe<{ farm: string }[]>(
      `SELECT farm_id::text AS farm FROM batch WHERE tenant_id = $1::uuid ORDER BY id LIMIT 1`,
      FARMER,
    );
    const farm = farms[0]?.farm ?? '';
    const all = await count(DEALER, 'consented_batch');
    await setConsent(`all_farms = false, farm_ids = ARRAY['${farm}'::uuid]`);
    const some = await count(DEALER, 'consented_batch');
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(all);
    await setConsent(`all_farms = false, farm_ids = ARRAY['${uuid7()}'::uuid]`);
    expect(await visible(DEALER)).toEqual([]);
    // No farm chosen is not the same as every farm.
    await expect(setConsent(`farm_ids = '{}'`)).rejects.toThrow(/consent_farms_check/);
    await setConsent(`all_farms = true, farm_ids = '{}'`);
  });

  it('ends with the expiry and when the farm account is closed', async () => {
    await setConsent(`expires_at = now() - interval '1 second'`);
    expect(await visible(DEALER)).toEqual([]);
    await setConsent(`expires_at = NULL`);
    await admin.tenant.update({ where: { id: FARMER }, data: { status: 'SUSPENDED' } });
    expect(await visible(DEALER)).toEqual([]);
    await admin.tenant.update({ where: { id: FARMER }, data: { status: 'ACTIVE' } });
    expect(await visible(DEALER)).toEqual(VIEWS);
  });

  it('lets the partner read its consent but not write one or widen it', async () => {
    expect(await count(DEALER, 'consent')).toBe(1);
    expect(await count(OTHER_DEALER, 'consent')).toBe(0);
    const widened = await as(DEALER, (tx) =>
      tx.$queryRawUnsafe(`UPDATE consent SET scopes = scopes || ARRAY['PROFIT'] RETURNING id`),
    );
    expect(widened).toEqual([]);
    await expect(
      as(OTHER_DEALER, (tx) => insertRow(tx, 'consent', consentRow({ grantee_tenant_id: OTHER_DEALER }))),
    ).rejects.toThrow(/row-level security/);
    await expect(run(DEALER, 'SELECT * FROM live_consent')).rejects.toThrow(/permission denied/);
    await expect(run(DEALER, `UPDATE consented_batch SET name = 'x'`)).rejects.toThrow();
  });

  it('a request is written by the partner, decided once by the farm, and seen by nobody else', async () => {
    const forged = (tenant: string, over: Record<string, unknown>): Promise<string> =>
      as(tenant, (tx) => insertRow(tx, 'consent_request', requestRow(over)));
    await expect(forged(OTHER_DEALER, {})).rejects.toThrow(/row-level security/);
    await expect(
      forged(DEALER, { status: 'DECLINED', decided_at: new Date(), decided_by: user }),
    ).rejects.toThrow(/row-level security/);
    await expect(forged(DEALER, { requested_scopes: ['EVERYTHING'] })).rejects.toThrow(/scopes_check/);

    const id = await forged(DEALER, {});
    await expect(forged(DEALER, {})).rejects.toThrow(/consent_request_pending_key|unique|23505/i);
    expect(await count(FARMER, 'consent_request')).toBe(1);
    expect(await count(DEALER, 'consent_request')).toBe(1);
    expect(await count(OTHER_FARMER, 'consent_request')).toBe(0);
    expect(await count(OTHER_DEALER, 'consent_request')).toBe(0);

    const decide = `UPDATE consent_request SET status = 'DECLINED', decided_at = now(), decided_by = $2::uuid
                     WHERE id = $1::uuid RETURNING id`;
    expect(await run(DEALER, decide, id, user)).toEqual([]);
    expect(await run(FARMER, decide, id, user)).toHaveLength(1);
    await expect(run(FARMER, decide, id, user)).rejects.toThrow(/APPEND_ONLY/);
  });

  it('a partner that only asked does not learn the name of the farm', async () => {
    const names = (tenant: string): Promise<unknown> =>
      run(tenant, `SELECT id::text FROM tenant WHERE id IN ($1::uuid, $2::uuid)`, OTHER_FARMER, OTHER_DEALER);
    await as(OTHER_DEALER, (tx) =>
      insertRow(
        tx,
        'consent_request',
        requestRow({ tenant_id: OTHER_FARMER, requester_tenant_id: OTHER_DEALER }),
      ),
    );
    expect(await names(OTHER_DEALER)).toEqual([{ id: OTHER_DEALER }]);
    expect(await names(OTHER_FARMER)).toHaveLength(2);
  });

  it('AC-17: closes everything when the consent is revoked, for good', async () => {
    await expect(as(FARMER, (tx) => insertRow(tx, 'consent', consentRow()))).rejects.toThrow(
      /consent_open_key|unique|23505/i,
    );
    await setConsent(`revoked_at = now(), revoked_by = '${user}'`);
    expect(await visible(DEALER)).toEqual([]);
    await expect(setConsent(`revoked_at = NULL, revoked_by = NULL`)).rejects.toThrow(/APPEND_ONLY/);
    expect(await count(DEALER, 'consent')).toBe(1);
    await as(FARMER, (tx) => insertRow(tx, 'consent', consentRow({ scopes: ['ALERTS'] })));
    expect(await visible(DEALER)).toEqual(['consented_alert']);
  });

  it('forces RLS on both tables and deletes neither', async () => {
    const rows = await admin.$queryRawUnsafe<{ ok: boolean }[]>(
      `SELECT relrowsecurity AND relforcerowsecurity AS ok FROM pg_class
        WHERE relname IN ('consent', 'consent_request')`,
    );
    expect(rows).toEqual([{ ok: true }, { ok: true }]);
    for (const table of ['consent', 'consent_request']) {
      expect(await run(FARMER, `DELETE FROM ${table} RETURNING id`)).toEqual([]);
    }
  });
});
