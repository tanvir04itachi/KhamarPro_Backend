import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  AUTH_DB_ROLE,
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { testMobile } from './factories';
import { insertRow } from './sql';

/**
 * B11 policies beyond plain tenant isolation (the generator covers that): a grantee reads their own
 * grants and the granting tenant; the tenant reads its grantees; recovery codes and login attempts are
 * for the auth service; invitations are found by token in the auth service context; a user reads the
 * farm access of their own memberships. Connects as khamar_app; fixtures are written as the superuser.
 */
const TENANT_A = uuid7();
const TENANT_B = uuid7();
const OWNER_A = uuid7();
const VET = uuid7(); // grant in A, nothing in B
const WORKER = uuid7(); // member of A with farm access
const FARM = uuid7();

describe('Users and access tables (B11) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let grantId: string;

  const AUTH: DbContext = { tenantId: null, userId: null, role: AUTH_DB_ROLE };
  const asUser = (userId: string): DbContext => ({ tenantId: null, userId, role: null });
  const inTenant = (tenantId: string, userId: string): DbContext => ({ tenantId, userId, role: 'OWNER' });
  const count = async (ctx: DbContext, sql: string, ...params: unknown[]): Promise<number> => {
    const rows = await tenantDb.run(ctx, (tx) => tx.$queryRawUnsafe<{ n: bigint }[]>(sql, ...params));
    return Number(rows[0]?.n ?? -1);
  };
  const exec = (ctx: DbContext, sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(ctx, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);

    for (const id of [TENANT_A, TENANT_B]) {
      await insertRow(admin, 'tenant', { id, type: 'FARM', name: `Farm ${id.slice(-4)}` });
    }
    for (const id of [OWNER_A, VET, WORKER]) {
      await insertRow(admin, 'app_user', { id, mobile: testMobile() });
    }
    await insertRow(admin, 'membership', {
      id: uuid7(),
      tenant_id: TENANT_A,
      user_id: OWNER_A,
      role: 'OWNER',
    });
    const workerMembership = await insertRow(admin, 'membership', {
      id: uuid7(),
      tenant_id: TENANT_A,
      user_id: WORKER,
      role: 'WORKER',
    });
    await insertRow(admin, 'farm', {
      id: FARM,
      tenant_id: TENANT_A,
      name: 'Farm',
      type: 'POULTRY',
      district: 'Gazipur',
      upazila: 'Sreepur',
    });
    await insertRow(admin, 'farm_access', {
      id: uuid7(),
      tenant_id: TENANT_A,
      membership_id: workerMembership,
      farm_id: FARM,
    });
    grantId = await insertRow(admin, 'access_grant', {
      id: uuid7(),
      tenant_id: TENANT_A,
      grantee_user_id: VET,
      role: 'VET',
      farm_ids: [FARM],
      expires_at: new Date(Date.now() + 86_400_000),
      created_by: OWNER_A,
    });
    await insertRow(admin, 'recovery_code', {
      id: uuid7(),
      tenant_id: TENANT_A,
      user_id: WORKER,
      issued_by: OWNER_A,
      code_hash: 'h',
      expires_at: new Date(Date.now() + 600_000),
    });
    await insertRow(admin, 'invitation', {
      id: uuid7(),
      tenant_id: TENANT_A,
      mobile: testMobile(),
      role: 'WORKER',
      token_hash: 'invite-hash',
      expires_at: new Date(Date.now() + 86_400_000),
    });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('forces RLS on the new tables', async () => {
    const rows = await admin.$queryRawUnsafe<{ relname: string; forced: boolean }[]>(
      `SELECT relname, relforcerowsecurity AS forced FROM pg_class
       WHERE relname IN ('access_grant', 'recovery_code', 'login_attempt') ORDER BY relname`,
    );
    expect(rows.map((r) => [r.relname, r.forced])).toEqual([
      ['access_grant', true],
      ['login_attempt', true],
      ['recovery_code', true],
    ]);
  });

  describe('access_grant', () => {
    it('shows the grantee their own grant and the granting tenant, without any tenant set', async () => {
      expect(await count(asUser(VET), 'SELECT count(*) AS n FROM access_grant')).toBe(1);
      expect(await count(asUser(WORKER), 'SELECT count(*) AS n FROM access_grant')).toBe(0);
      expect(await count(asUser(VET), 'SELECT count(*) AS n FROM tenant WHERE id = $1::uuid', TENANT_A)).toBe(
        1,
      );
      expect(await count(asUser(VET), 'SELECT count(*) AS n FROM tenant WHERE id = $1::uuid', TENANT_B)).toBe(
        0,
      );
      // The grantee cannot extend or edit their own grant.
      expect(
        await exec(asUser(VET), `UPDATE access_grant SET expires_at = expires_at + interval '1 year'`),
      ).toBe(0);
    });

    it('shows the granting tenant the grantee, and no other tenant', async () => {
      const sql = 'SELECT count(*) AS n FROM app_user WHERE id = $1::uuid';
      expect(await count(inTenant(TENANT_A, OWNER_A), sql, VET)).toBe(1);
      expect(await count(inTenant(TENANT_B, OWNER_A), sql, VET)).toBe(0);
      expect(await count(inTenant(TENANT_B, OWNER_A), 'SELECT count(*) AS n FROM access_grant')).toBe(0);
    });

    it('closes the tenant row to the grantee once revoked, and refuses other roles', async () => {
      await expect(
        exec(
          inTenant(TENANT_A, OWNER_A),
          `INSERT INTO access_grant (id, tenant_id, grantee_user_id, role, farm_ids, expires_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, 'WORKER', '{}', now() + interval '1 day')`,
          uuid7(),
          TENANT_A,
          WORKER,
        ),
      ).rejects.toThrow(/access_grant_role_check/);
      expect(
        await exec(
          inTenant(TENANT_A, OWNER_A),
          `UPDATE access_grant SET revoked_at = now() WHERE id = $1::uuid`,
          grantId,
        ),
      ).toBe(1);
      expect(await count(asUser(VET), 'SELECT count(*) AS n FROM tenant WHERE id = $1::uuid', TENANT_A)).toBe(
        0,
      );
      expect(await count(asUser(VET), 'SELECT count(*) AS n FROM access_grant')).toBe(1);
      expect(await exec(inTenant(TENANT_A, OWNER_A), 'DELETE FROM access_grant')).toBe(0);
    });
  });

  describe('recovery_code', () => {
    it('is read and used by the auth service, never by the member it is for', async () => {
      expect(await count(AUTH, 'SELECT count(*) AS n FROM recovery_code')).toBe(1);
      expect(await count(asUser(WORKER), 'SELECT count(*) AS n FROM recovery_code')).toBe(0);
      expect(await exec(AUTH, 'UPDATE recovery_code SET used_at = now()')).toBe(1);
      expect(await exec(inTenant(TENANT_A, OWNER_A), 'DELETE FROM recovery_code')).toBe(0);
      // Issuing needs the tenant context; the auth service alone cannot create codes.
      await expect(
        exec(
          AUTH,
          `INSERT INTO recovery_code (id, tenant_id, user_id, issued_by, code_hash, expires_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'h', now() + interval '10 min')`,
          uuid7(),
          TENANT_A,
          WORKER,
          OWNER_A,
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('refuses a code an owner issues to themselves', async () => {
      await expect(
        exec(
          inTenant(TENANT_A, OWNER_A),
          `INSERT INTO recovery_code (id, tenant_id, user_id, issued_by, code_hash, expires_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $3::uuid, 'h', now() + interval '10 min')`,
          uuid7(),
          TENANT_A,
          OWNER_A,
        ),
      ).rejects.toThrow(/recovery_code_not_self_check/);
    });
  });

  it('keeps login_attempt to the auth service', async () => {
    expect(
      await exec(
        AUTH,
        `INSERT INTO login_attempt (id, kind, ip) VALUES ($1::uuid, 'RECOVERY', '10.0.0.1')`,
        uuid7(),
      ),
    ).toBe(1);
    expect(await count(AUTH, 'SELECT count(*) AS n FROM login_attempt')).toBe(1);
    expect(await count(asUser(WORKER), 'SELECT count(*) AS n FROM login_attempt')).toBe(0);
    await expect(
      exec(asUser(WORKER), `INSERT INTO login_attempt (id, kind) VALUES ($1::uuid, 'RECOVERY')`, uuid7()),
    ).rejects.toThrow(/row-level security/);
    await expect(
      exec(AUTH, `INSERT INTO login_attempt (id, kind) VALUES ($1::uuid, 'PASSWORD')`, uuid7()),
    ).rejects.toThrow(/login_attempt_kind_check/);
  });

  it('lets the auth service find an invitation by token, and no plain user', async () => {
    const sql = `SELECT count(*) AS n FROM invitation WHERE token_hash = 'invite-hash'`;
    expect(await count(AUTH, sql)).toBe(1);
    expect(await count(asUser(WORKER), sql)).toBe(0);
    expect(
      await exec(AUTH, `UPDATE invitation SET accepted_at = now() WHERE token_hash = 'invite-hash'`),
    ).toBe(1);
  });

  it('shows a user the farm access of their own memberships only', async () => {
    expect(await count(asUser(WORKER), 'SELECT count(*) AS n FROM farm_access')).toBe(1);
    expect(await count(asUser(VET), 'SELECT count(*) AS n FROM farm_access')).toBe(0);
    expect(await count(asUser(OWNER_A), 'SELECT count(*) AS n FROM farm_access')).toBe(0);
  });
});
