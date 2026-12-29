import { generateKeyPairSync } from 'node:crypto';

import { Controller, Get, Module, Param } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import {
  Capability,
  Ctx,
  FarmScope,
  FinanceField,
  type RequestContext,
  RequestContextStorage,
  RequireTenant,
  toDbContext,
} from '../../src/common/auth';
import { TenantPrismaService } from '../../src/infrastructure/prisma';
import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/**
 * B10 end to end on a real database: access token, live session, X-Tenant-Id membership, capability
 * matrix, farm scope, finance field stripping (FR-USR-02, NFR-SEC-03/04, AC-12). The probe controller
 * exists only in this test; real endpoints use the same decorators from B11 on.
 */
class BatchSummary {
  name = 'Batch 1';
  @FinanceField() profit = '1200.00';
}

@Controller('probe')
class ProbeController {
  constructor(private readonly tx: TenantPrismaService) {}

  @Get('me')
  me(@Ctx() ctx: RequestContext): Record<string, unknown> {
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      role: ctx.role,
      capabilities: ctx.capabilities.size,
    };
  }

  @Get('tenant')
  @RequireTenant()
  tenant(@Ctx() ctx: RequestContext): Record<string, unknown> {
    return {
      tenantId: ctx.tenantId,
      tenantType: ctx.tenantType,
      role: ctx.role,
      stored: RequestContextStorage.current() === ctx,
    };
  }

  @Get('finance')
  @Capability('finance.view')
  finance(): Record<string, unknown> {
    return { profit: '1200.00' };
  }

  @Get('summary')
  @Capability('batch.view')
  summary(): BatchSummary {
    return new BatchSummary();
  }

  @Get('farms/:farmId')
  @Capability('farm.view')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  farm(@Param('farmId') farmId: string): Record<string, unknown> {
    return { farmId };
  }

  /** The RLS settings the request's transactions run with. */
  @Get('rls')
  @RequireTenant()
  async rls(@Ctx() ctx: RequestContext): Promise<Record<string, unknown>> {
    const [row] = await this.tx.run(
      toDbContext(ctx),
      (db) =>
        db.$queryRaw<{ tenant: string; usr: string; role: string }[]>`
        SELECT current_setting('app.tenant_id') AS tenant, current_setting('app.user_id') AS usr,
               current_setting('app.role') AS role`,
    );
    return { ...row };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: string): string => k.replace(/\n/g, '\\n');
const FARM_A = uuid7();
const FARM_B = uuid7();

interface Account {
  readonly userId: string;
  readonly tenantId: string;
  readonly deviceId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
}

describe('Request context, RBAC and finance stripping (B10) over HTTP', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: NestExpressApplication;
  let sms: FakeSmsAdapter;
  const clock = new FixedClock('2026-12-27T06:00:00Z');
  let seq = 0;

  let owner: Account;
  let worker: Account;
  let manager: Account;
  let outsider: Account;

  const api = () => request(app.getHttpServer());
  const get = (path: string, who: Account, tenantId: string | null = owner.tenantId) => {
    const req = api().get(`/api/v1/probe/${path}`).set('Authorization', `Bearer ${who.accessToken}`);
    return tenantId ? req.set('X-Tenant-Id', tenantId) : req;
  };

  /** Signs a new number up through the real auth endpoints (B09). */
  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801912${String(seq).padStart(6, '0')}`;
    const deviceId = uuid7();
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.10.0.${seq}`)
      .send({ mobile, purpose: 'SIGNUP' })
      .expect(200);
    const code = /KhamarPro code: (\d{6})/.exec(sms.lastTo(mobile)?.text ?? '')?.[1] ?? '';
    const verified = await api()
      .post('/api/v1/auth/otp/verify')
      .send({ otpRequestId: otp.body.data.otpRequestId, code, deviceId })
      .expect(200);
    const res = await api()
      .post('/api/v1/auth/signup')
      .send({
        signupToken: verified.body.data.signupToken,
        name: `User ${seq}`,
        language: 'bn',
        numerals: 'BN',
        tenantType: 'FARM',
        tenantName: `Farm ${seq}`,
        acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
      })
      .expect(201);
    const d = res.body.data;
    return {
      userId: d.user.id,
      tenantId: d.tenants[0].id,
      deviceId,
      accessToken: d.accessToken,
      refreshToken: d.refreshToken,
    };
  }

  /** What B11 invitations will do: a membership in the owner's tenant, with farm assignments. */
  async function addMember(
    who: Account,
    role: string,
    opts: { canViewFinance?: boolean; farms?: string[] } = {},
  ): Promise<string> {
    const membershipId = uuid7();
    await admin.$executeRawUnsafe(
      `INSERT INTO membership (id, tenant_id, user_id, role, can_view_finance)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::role, $5)`,
      membershipId,
      owner.tenantId,
      who.userId,
      role,
      opts.canViewFinance ?? false,
    );
    for (const farmId of opts.farms ?? []) {
      await admin.$executeRawUnsafe(
        `INSERT INTO farm_access (id, tenant_id, membership_id, farm_id) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
        uuid7(),
        owner.tenantId,
        membershipId,
        farmId,
      );
    }
    return membershipId;
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    ({ app } = await createTestApp({
      env: {
        DATABASE_URL: db.appUrl,
        JWT_PRIVATE_KEY: pem(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
        JWT_PUBLIC_KEY: pem(keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
        JWT_KID: 'test',
        TRUST_PROXY: 'true',
      },
      overrides: [{ provide: CLOCK, useValue: clock }],
      imports: [ProbeModule],
    }));
    sms = app.get<FakeSmsAdapter>(SMS_PORT);
    owner = await signUp();
    worker = await signUp();
    manager = await signUp();
    outsider = await signUp();
    for (const id of [FARM_A, FARM_B]) {
      await admin.$executeRawUnsafe(
        `INSERT INTO farm (id, tenant_id, name, type, district, upazila)
         VALUES ($1::uuid, $2::uuid, 'Farm', 'POULTRY', 'Gazipur', 'Sreepur')`,
        id,
        owner.tenantId,
      );
    }
    await addMember(worker, 'WORKER', { farms: [FARM_A] });
    await addMember(manager, 'MANAGER', { farms: [FARM_A, FARM_B] });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('needs an access token on every route that is not public', async () => {
    const none = await api().get('/api/v1/probe/me').expect(401);
    expect(none.body.error).toMatchObject({
      code: 'UNAUTHENTICATED',
      details: [{ field: 'Authorization', issue: 'required' }],
    });
    await api().get('/api/v1/probe/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    await api().get('/api/v1/health').expect(200);
  });

  it('builds the context without a tenant, and requires X-Tenant-Id where the route needs one', async () => {
    const me = await get('me', owner, null).expect(200);
    expect(me.body.data).toEqual({ userId: owner.userId, tenantId: null, role: null, capabilities: 0 });
    const missing = await get('tenant', owner, null).expect(400);
    expect(missing.body.error.details).toEqual([{ field: 'X-Tenant-Id', issue: 'required' }]);
    const t = await get('tenant', owner).expect(200);
    expect(t.body.data).toEqual({
      tenantId: owner.tenantId,
      tenantType: 'FARM',
      role: 'OWNER',
      stored: true,
    });
  });

  it('refuses a tenant the caller does not belong to (403) and never leaks it', async () => {
    const res = await get('tenant', outsider).expect(403);
    expect(res.body.error).toMatchObject({
      code: 'FORBIDDEN_ROLE',
      details: [{ field: 'X-Tenant-Id', issue: 'notAMember' }],
    });
    // Their own tenant works.
    await get('tenant', outsider, outsider.tenantId).expect(200);
  });

  it('keeps a worker away from money: 403 on finance routes, no finance fields anywhere (AC-12)', async () => {
    const denied = await get('finance', worker).expect(403);
    expect(denied.body.error).toMatchObject({
      code: 'FORBIDDEN_ROLE',
      details: [{ issue: 'capability', capability: 'finance.view' }],
    });
    const summary = await get('summary', worker).expect(200);
    expect(summary.body.data).toEqual({ name: 'Batch 1' });
    expect(summary.text).not.toContain('profit');

    const ownerSummary = await get('summary', owner).expect(200);
    expect(ownerSummary.body.data).toEqual({ name: 'Batch 1', profit: '1200.00' });
    await get('finance', owner).expect(200);
  });

  it('gives a manager finance only with can_view_finance', async () => {
    await get('finance', manager).expect(403);
    expect((await get('summary', manager).expect(200)).body.data).not.toHaveProperty('profit');
    await admin.$executeRawUnsafe(
      `UPDATE membership SET can_view_finance = true WHERE tenant_id = $1::uuid AND user_id = $2::uuid`,
      owner.tenantId,
      manager.userId,
    );
    await get('finance', manager).expect(200);
    expect((await get('summary', manager).expect(200)).body.data).toHaveProperty('profit', '1200.00');
  });

  it('limits members to their assigned farms (404 otherwise); owners see every farm', async () => {
    await get(`farms/${FARM_A}`, worker).expect(200);
    const hidden = await get(`farms/${FARM_B}`, worker).expect(404);
    expect(hidden.body.error.code).toBe('NOT_FOUND');
    await get(`farms/${FARM_B}`, manager).expect(200);
    await get(`farms/${uuid7()}`, owner).expect(200);
  });

  it('runs database work with the request RLS settings', async () => {
    const res = await get('rls', worker).expect(200);
    expect(res.body.data).toEqual({ tenant: owner.tenantId, usr: worker.userId, role: 'WORKER' });
  });

  it('binds the token to its device', async () => {
    await get('me', owner, null).set('X-Device-Id', owner.deviceId).expect(200);
    const res = await get('me', owner, null).set('X-Device-Id', uuid7()).expect(401);
    expect(res.body.error.details).toEqual([{ field: 'X-Device-Id', issue: 'deviceMismatch' }]);
  });

  it('cuts access at once when the membership or the user is deactivated', async () => {
    const extra = await signUp();
    await addMember(extra, 'ACCOUNTANT');
    await get('finance', extra).expect(200);
    await admin.$executeRawUnsafe(
      `UPDATE membership SET status = 'DEACTIVATED' WHERE tenant_id = $1::uuid AND user_id = $2::uuid`,
      owner.tenantId,
      extra.userId,
    );
    await get('finance', extra).expect(403);
    await admin.$executeRawUnsafe(
      `UPDATE app_user SET status = 'DEACTIVATED' WHERE id = $1::uuid`,
      extra.userId,
    );
    const res = await get('me', extra, null).expect(401);
    expect(res.body.error.details).toEqual([{ issue: 'sessionEnded' }]);
  });

  it('ends the access token with its session: refresh reuse and a revoked device', async () => {
    const victim = await signUp();
    await get('me', victim, null).expect(200);
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: victim.refreshToken, deviceId: victim.deviceId })
      .expect(200);
    // The old access token still works after a normal rotation…
    await get('me', victim, null).expect(200);
    // …but not after the rotated refresh token is reused (the family is revoked).
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: victim.refreshToken, deviceId: victim.deviceId })
      .expect(401);
    await get('me', victim, null).expect(401);

    const other = await signUp();
    await admin.$executeRawUnsafe(`UPDATE device SET revoked_at = now() WHERE id = $1::uuid`, other.deviceId);
    await get('me', other, null).expect(401);
  });

  it('answers TOKEN_EXPIRED after 15 minutes so the client refreshes', async () => {
    clock.advance(15 * 60 * 1000 + 1000);
    const res = await get('me', owner, null).expect(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });
});
