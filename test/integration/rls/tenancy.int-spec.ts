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
 * B08 tenancy RLS (DatabaseSchema §2, AC-11). `tenant` and `app_user` have no tenant_id, so the
 * generator does not cover them; membership's cross-tenant self-read, the auth service context and the
 * CHECK constraints are tested here too. Connects as khamar_app; setup rows are written as the superuser.
 */
const TENANT_A = uuid7();
const TENANT_B = uuid7();
const TENANT_C = uuid7(); // ALICE was a member, now deactivated
const ALICE = uuid7(); // member of A and B
const BOB = uuid7(); // member of B only
const ALICE_MOBILE = testMobile();

describe('Tenancy tables (B08) as khamar_app', () => {
  let db: TestDatabase;
  let owner: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let membershipAliceA: string;

  const asUser = (tenantId: string | null, userId: string | null): DbContext => ({
    tenantId,
    userId,
    role: 'OWNER',
  });
  const count = async (ctx: DbContext, sql: string, ...params: unknown[]): Promise<number> => {
    const rows = await tenantDb.run(ctx, (tx) => tx.$queryRawUnsafe<{ n: bigint }[]>(sql, ...params));
    return Number(rows[0]?.n ?? -1);
  };
  const exec = (ctx: DbContext, sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(ctx, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    owner = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);

    for (const [id, name] of [
      [TENANT_A, 'Rahim Poultry'],
      [TENANT_B, 'Karim Fisheries'],
      [TENANT_C, 'Old Farm'],
    ] as const) {
      await insertRow(owner, 'tenant', { id, type: 'FARM', name });
    }
    await insertRow(owner, 'app_user', { id: ALICE, mobile: ALICE_MOBILE, name: 'Alice' });
    await insertRow(owner, 'app_user', { id: BOB, mobile: testMobile(), name: 'Bob' });
    membershipAliceA = await insertRow(owner, 'membership', {
      id: uuid7(),
      tenant_id: TENANT_A,
      user_id: ALICE,
      role: 'OWNER',
    });
    await insertRow(owner, 'membership', {
      id: uuid7(),
      tenant_id: TENANT_B,
      user_id: ALICE,
      role: 'WORKER',
    });
    await insertRow(owner, 'membership', { id: uuid7(), tenant_id: TENANT_B, user_id: BOB, role: 'OWNER' });
    await insertRow(owner, 'membership', {
      id: uuid7(),
      tenant_id: TENANT_C,
      user_id: ALICE,
      role: 'WORKER',
      status: 'DEACTIVATED',
    });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await owner?.$disconnect();
    await db?.stop();
  });

  describe('tenant', () => {
    it('shows the current tenant and nothing without context', async () => {
      expect(await count(asUser(TENANT_A, null), `SELECT count(*) AS n FROM tenant`)).toBe(1);
      expect(await count(asUser(null, null), `SELECT count(*) AS n FROM tenant`)).toBe(0);
    });

    it("hides another tenant's row and refuses to change it", async () => {
      const ctxB = asUser(TENANT_B, BOB);
      expect(await count(ctxB, `SELECT count(*) AS n FROM tenant WHERE id = $1::uuid`, TENANT_A)).toBe(0);
      expect(await exec(ctxB, `UPDATE tenant SET name = 'x' WHERE id = $1::uuid`, TENANT_A)).toBe(0);
      expect(await exec(ctxB, `DELETE FROM tenant WHERE id = $1::uuid`, TENANT_A)).toBe(0);
    });

    it('lists the tenants of active memberships only (/me/tenants)', async () => {
      const rows = await tenantDb.run(asUser(null, ALICE), (tx) =>
        tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id::text AS id FROM tenant ORDER BY name`),
      );
      expect(rows.map((r) => r.id).sort()).toEqual([TENANT_A, TENANT_B].sort());
    });

    it('creates a tenant only under its own id and never deletes one', async () => {
      const fresh = uuid7();
      await tenantDb.run(asUser(fresh, null), (tx) =>
        insertRow(tx, 'tenant', { id: fresh, type: 'FARM', name: 'New farm' }),
      );
      await expect(
        tenantDb.run(asUser(TENANT_A, ALICE), (tx) =>
          insertRow(tx, 'tenant', { id: uuid7(), type: 'FARM', name: 'Forged' }),
        ),
      ).rejects.toThrow(/row-level security/);
      expect(await exec(asUser(TENANT_A, ALICE), `DELETE FROM tenant WHERE id = $1::uuid`, TENANT_A)).toBe(0);
    });

    it('refuses an unknown status', async () => {
      await expect(
        insertRow(owner, 'tenant', { id: uuid7(), type: 'FARM', name: 'x', status: 'PAUSED' }),
      ).rejects.toThrow(/tenant_status_check/);
    });
  });

  describe('app_user', () => {
    it('shows the own row and members of the current tenant only', async () => {
      // Alice in A: herself only (Bob is not in A).
      expect(await count(asUser(TENANT_A, ALICE), `SELECT count(*) AS n FROM app_user`)).toBe(1);
      // Bob in B: himself and Alice (both members of B).
      expect(await count(asUser(TENANT_B, BOB), `SELECT count(*) AS n FROM app_user`)).toBe(2);
      // Alice working in A cannot see Bob, who belongs to B only.
      expect(
        await count(asUser(TENANT_A, ALICE), `SELECT count(*) AS n FROM app_user WHERE id = $1::uuid`, BOB),
      ).toBe(0);
      expect(await count(asUser(null, null), `SELECT count(*) AS n FROM app_user`)).toBe(0);
    });

    it('lets a user update only their own row and nobody delete one', async () => {
      expect(
        await exec(asUser(TENANT_B, BOB), `UPDATE app_user SET name = 'x' WHERE id = $1::uuid`, ALICE),
      ).toBe(0);
      expect(
        await exec(asUser(TENANT_B, BOB), `UPDATE app_user SET language = 'en' WHERE id = $1::uuid`, BOB),
      ).toBe(1);
      expect(await exec(asUser(TENANT_B, BOB), `DELETE FROM app_user WHERE id = $1::uuid`, BOB)).toBe(0);
    });

    it('lets only the auth service find and create users by mobile', async () => {
      const auth: DbContext = { tenantId: null, userId: null, role: AUTH_DB_ROLE };
      expect(await count(auth, `SELECT count(*) AS n FROM app_user WHERE mobile = $1`, ALICE_MOBILE)).toBe(1);
      expect(
        await count(
          asUser(TENANT_B, BOB),
          `SELECT count(*) AS n FROM app_user WHERE mobile = $1`,
          testMobile(),
        ),
      ).toBe(0);

      await tenantDb.run(auth, (tx) => insertRow(tx, 'app_user', { id: uuid7(), mobile: testMobile() }));
      await expect(
        tenantDb.run(asUser(TENANT_A, ALICE), (tx) =>
          insertRow(tx, 'app_user', { id: uuid7(), mobile: testMobile() }),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('refuses a mobile number that is not E.164', async () => {
      await expect(insertRow(owner, 'app_user', { id: uuid7(), mobile: '01712345678' })).rejects.toThrow(
        /app_user_mobile_check/,
      );
    });
  });

  describe('membership', () => {
    it("shows a user's own memberships in every tenant, but no other tenant's members", async () => {
      expect(await count(asUser(null, ALICE), `SELECT count(*) AS n FROM membership`)).toBe(3);
      // Alice in A cannot see Bob's membership of B.
      expect(
        await count(
          asUser(TENANT_A, ALICE),
          `SELECT count(*) AS n FROM membership WHERE user_id = $1::uuid`,
          BOB,
        ),
      ).toBe(0);
    });

    it('does not let a user change their own membership from outside its tenant', async () => {
      expect(
        await exec(
          asUser(TENANT_B, ALICE),
          `UPDATE membership SET role = 'OWNER' WHERE id = $1::uuid`,
          membershipAliceA,
        ),
      ).toBe(0);
    });
  });

  describe('farm_access', () => {
    it("cannot point at another tenant's membership", async () => {
      await expect(
        tenantDb.run(asUser(TENANT_B, BOB), (tx) =>
          insertRow(tx, 'farm_access', {
            id: uuid7(),
            tenant_id: TENANT_B,
            membership_id: membershipAliceA,
            farm_id: uuid7(),
          }),
        ),
      ).rejects.toThrow(/farm_access_tenant_id_membership_id_fkey/);
    });
  });

  describe('invitation', () => {
    it.each(['SUPER_ADMIN', 'EXPERT_REVIEWER'])('refuses the platform role %s', async (role) => {
      await expect(
        tenantDb.run(asUser(TENANT_A, ALICE), (tx) =>
          insertRow(tx, 'invitation', {
            id: uuid7(),
            tenant_id: TENANT_A,
            mobile: testMobile(),
            role,
            token_hash: uuid7(),
            expires_at: new Date(Date.now() + 86_400_000),
          }),
        ),
      ).rejects.toThrow(/invitation_role_check/);
    });
  });
});
