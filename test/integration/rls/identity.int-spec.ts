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
 * B09 session tables (DatabaseSchema §2): otp_request, device and refresh_token have no tenant_id, so
 * the generator does not cover them. Only the auth service context reaches OTPs; a user sees their own
 * devices and sessions; nobody deletes a session row. Connects as khamar_app.
 */
const ALICE = uuid7();
const BOB = uuid7();
const ALICE_DEVICE = uuid7();
const BOB_DEVICE = uuid7();

describe('Session tables (B09) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;

  const AUTH: DbContext = { tenantId: null, userId: null, role: AUTH_DB_ROLE };
  const asUser = (userId: string): DbContext => ({ tenantId: null, userId, role: 'OWNER' });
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

    await insertRow(admin, 'app_user', { id: ALICE, mobile: testMobile(), name: 'Alice' });
    await insertRow(admin, 'app_user', { id: BOB, mobile: testMobile(), name: 'Bob' });
    await insertRow(admin, 'device', { id: ALICE_DEVICE, user_id: ALICE, platform: 'ANDROID' });
    await insertRow(admin, 'device', { id: BOB_DEVICE, user_id: BOB, platform: 'WEB' });
    for (const [user, device] of [
      [ALICE, ALICE_DEVICE],
      [BOB, BOB_DEVICE],
    ] as const) {
      await insertRow(admin, 'refresh_token', {
        id: uuid7(),
        user_id: user,
        device_id: device,
        token_hash: `hash-${user}`,
        family_id: uuid7(),
        expires_at: new Date('2027-01-30T00:00:00Z'),
      });
    }
    await insertRow(admin, 'otp_request', {
      id: uuid7(),
      mobile: testMobile(),
      purpose: 'LOGIN',
      code_hash: 'x',
      expires_at: new Date('2030-01-01T00:00:00Z'),
    });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('forces RLS on all three tables', async () => {
    const rows = await admin.$queryRawUnsafe<{ relname: string; forced: boolean }[]>(
      `SELECT relname, relforcerowsecurity AS forced FROM pg_class
       WHERE relname IN ('otp_request', 'device', 'refresh_token') ORDER BY relname`,
    );
    expect(rows).toEqual([
      { relname: 'device', forced: true },
      { relname: 'otp_request', forced: true },
      { relname: 'refresh_token', forced: true },
    ]);
  });

  describe('otp_request', () => {
    it('is visible and writable only in the auth service context', async () => {
      expect(await count(AUTH, 'SELECT count(*) AS n FROM otp_request')).toBe(1);
      expect(await count(asUser(ALICE), 'SELECT count(*) AS n FROM otp_request')).toBe(0);
      expect(
        await count({ tenantId: null, userId: null, role: null }, 'SELECT count(*) AS n FROM otp_request'),
      ).toBe(0);
      await expect(
        exec(
          asUser(ALICE),
          `INSERT INTO otp_request (id, mobile, purpose, code_hash, expires_at)
           VALUES ($1::uuid, $2, 'LOGIN', 'x', now() + interval '5 min')`,
          uuid7(),
          testMobile(),
        ),
      ).rejects.toThrow(/row-level security/);
      expect(await exec(asUser(ALICE), `UPDATE otp_request SET attempts = 5`)).toBe(0);
    });

    it('refuses more than 5 attempts and a non-E.164 number', async () => {
      await expect(exec(AUTH, `UPDATE otp_request SET attempts = 6`)).rejects.toThrow(
        /otp_request_attempts_check/,
      );
      await expect(
        exec(
          AUTH,
          `INSERT INTO otp_request (id, mobile, purpose, code_hash, expires_at)
           VALUES ($1::uuid, '01712345678', 'LOGIN', 'x', now() + interval '5 min')`,
          uuid7(),
        ),
      ).rejects.toThrow(/otp_request_mobile_check/);
    });
  });

  describe('device', () => {
    it('shows a user only their own devices and lets them update only those', async () => {
      expect(await count(asUser(ALICE), 'SELECT count(*) AS n FROM device')).toBe(1);
      expect(
        await count(asUser(ALICE), 'SELECT count(*) AS n FROM device WHERE id = $1::uuid', BOB_DEVICE),
      ).toBe(0);
      expect(await exec(asUser(ALICE), `UPDATE device SET name = 'x' WHERE id = $1::uuid`, BOB_DEVICE)).toBe(
        0,
      );
      expect(
        await exec(asUser(ALICE), `UPDATE device SET name = 'Mine' WHERE id = $1::uuid`, ALICE_DEVICE),
      ).toBe(1);
      // Handing the device to another user from a user context is refused (WITH CHECK).
      await expect(
        exec(asUser(ALICE), `UPDATE device SET user_id = $1::uuid WHERE id = $2::uuid`, BOB, ALICE_DEVICE),
      ).rejects.toThrow(/row-level security/);
    });

    it('lets the auth service see every device and refuses an unknown platform', async () => {
      expect(await count(AUTH, 'SELECT count(*) AS n FROM device')).toBe(2);
      await expect(
        exec(AUTH, `UPDATE device SET platform = 'IOS' WHERE id = $1::uuid`, ALICE_DEVICE),
      ).rejects.toThrow(/device_platform_check/);
    });
  });

  describe('refresh_token', () => {
    it('shows a user only their own sessions and lets no user change one', async () => {
      expect(await count(asUser(ALICE), 'SELECT count(*) AS n FROM refresh_token')).toBe(1);
      expect(
        await count(asUser(ALICE), 'SELECT count(*) AS n FROM refresh_token WHERE user_id = $1::uuid', BOB),
      ).toBe(0);
      expect(await exec(asUser(ALICE), `UPDATE refresh_token SET revoked_at = now()`)).toBe(0);
    });

    it('lets the auth service rotate tokens but nobody delete one', async () => {
      expect(await count(AUTH, 'SELECT count(*) AS n FROM refresh_token')).toBe(2);
      expect(
        await exec(AUTH, `UPDATE refresh_token SET rotated_at = now() WHERE user_id = $1::uuid`, ALICE),
      ).toBe(1);
      expect(await exec(AUTH, `DELETE FROM refresh_token`)).toBe(0);
      expect(await exec(asUser(ALICE), `DELETE FROM refresh_token`)).toBe(0);
      expect(await count(AUTH, 'SELECT count(*) AS n FROM refresh_token')).toBe(2);
    });
  });
});
