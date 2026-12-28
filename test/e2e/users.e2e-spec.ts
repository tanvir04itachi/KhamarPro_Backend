import { generateKeyPairSync } from 'node:crypto';

import { type NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/**
 * B11 end to end on a real database (APIEndpoint §3–4; FR-USR-03..06, FR-USR-08, AC-22): /me,
 * invitations for new and registered numbers, the team list, deactivation, device revocation,
 * owner-issued recovery codes, account lockout and consultant access grants.
 */
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: string): string => k.replace(/\n/g, '\\n');

let seq = 0;
const nextMobile = (): string => {
  seq += 1;
  return `+8801712${String(seq).padStart(6, '0')}`;
};
let ipSeq = 0;
const nextIp = (): string => {
  ipSeq += 1;
  return `10.11.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
};

interface Session {
  readonly mobile: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly token: string;
  readonly tenantId: string | null;
  /** The two farms of an owner made by owner(). */
  readonly farms: readonly [string, string] | null;
}

const farmOf = (o: Session, n: 0 | 1 = 0): string => {
  if (!o.farms) throw new Error('not an owner session');
  return o.farms[n];
};

describe('Users, invitations, recovery and grants (B11) over HTTP', () => {
  let db: TestDatabase;
  let app: NestExpressApplication;
  let sms: FakeSmsAdapter;
  const clock = new FixedClock('2026-12-27T06:00:00Z');

  const api = () => request(app.getHttpServer());
  const as = (s: Session, tenantId: string | null = s.tenantId) => ({
    get: (path: string) => withAuth(api().get(path), s, tenantId),
    post: (path: string) => withAuth(api().post(path), s, tenantId),
    patch: (path: string) => withAuth(api().patch(path), s, tenantId),
    delete: (path: string) => withAuth(api().delete(path), s, tenantId),
  });
  function withAuth(req: request.Test, s: Session, tenantId: string | null): request.Test {
    req.set('Authorization', `Bearer ${s.token}`);
    if (tenantId) req.set('X-Tenant-Id', tenantId);
    return req;
  }

  const lastOtp = (mobile: string): string => {
    const match = /KhamarPro code: (\d{6})/.exec(sms.lastTo(mobile)?.text ?? '');
    if (!match?.[1]) throw new Error(`no OTP sent to ${mobile}`);
    return match[1];
  };
  const lastInviteToken = (mobile: string): string => {
    const match = /\/invite\/(inv_[A-Za-z0-9_-]+)/.exec(sms.lastTo(mobile)?.text ?? '');
    if (!match?.[1]) throw new Error(`no invitation sent to ${mobile}`);
    return match[1];
  };

  async function requestOtp(mobile: string): Promise<string> {
    // Past the 60 s resend gap of the previous OTP to this number.
    clock.advance(61_000);
    const res = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', nextIp())
      .send({ mobile, purpose: 'LOGIN' })
      .expect(200);
    return res.body.data.otpRequestId as string;
  }

  async function verify(mobile: string, deviceId: string, code?: string): Promise<request.Response> {
    const otpRequestId = await requestOtp(mobile);
    return api()
      .post('/api/v1/auth/otp/verify')
      .send({ otpRequestId, code: code ?? lastOtp(mobile), deviceId });
  }

  const sessionOf = (mobile: string, deviceId: string, data: Record<string, unknown>): Session => {
    const user = data['user'] as { id: string };
    const tenants = data['tenants'] as { id: string }[];
    return {
      mobile,
      userId: user.id,
      deviceId,
      token: data['accessToken'] as string,
      tenantId: tenants[0]?.id ?? null,
      farms: null,
    };
  };

  /** A new farm owner with their own tenant and two farms. */
  async function owner(): Promise<Session> {
    const mobile = nextMobile();
    const deviceId = uuid7();
    const verified = await verify(mobile, deviceId);
    const res = await api()
      .post('/api/v1/auth/signup')
      .send({
        signupToken: verified.body.data.signupToken,
        name: 'মালিক',
        language: 'bn',
        numerals: 'BN',
        tenantType: 'FARM',
        tenantName: 'মদিনা খামার',
        acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
      })
      .expect(201);
    const session = sessionOf(mobile, deviceId, res.body.data);
    const farm = async (name: string): Promise<string> => {
      const created = await as(session)
        .post('/api/v1/farms')
        .send({ name, type: 'POULTRY', district: 'গাজীপুর', upazila: 'শ্রীপুর' })
        .expect(201);
      return created.body.data.id as string;
    };
    return { ...session, farms: [await farm('খামার ১'), await farm('খামার ২')] };
  }

  async function login(mobile: string, deviceId = uuid7()): Promise<Session> {
    const res = await verify(mobile, deviceId);
    expect(res.status).toBe(200);
    return sessionOf(mobile, deviceId, res.body.data);
  }

  const invite = (o: Session, body: Record<string, unknown>) =>
    as(o)
      .post('/api/v1/users/invitations')
      .send({ farmIds: [], ...body });

  /** A new number invited by the owner, signed up through the link. */
  async function invitedMember(o: Session, role = 'WORKER', farmIds = [farmOf(o)]): Promise<Session> {
    const mobile = nextMobile();
    await invite(o, { mobile, role, farmIds }).expect(201);
    const token = lastInviteToken(mobile);
    const deviceId = uuid7();
    const verified = await verify(mobile, deviceId);
    const res = await api()
      .post(`/api/v1/invitations/${token}/signup`)
      .send({ signupToken: verified.body.data.signupToken, name: 'করিম', language: 'bn', numerals: 'BN' })
      .expect(201);
    return sessionOf(mobile, deviceId, res.body.data);
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    ({ app } = await createTestApp({
      env: {
        DATABASE_URL: db.appUrl,
        JWT_PRIVATE_KEY: pem(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
        JWT_PUBLIC_KEY: pem(keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
        JWT_KID: 'test',
        TRUST_PROXY: 'true',
      },
      overrides: [{ provide: CLOCK, useValue: clock }],
    }));
    sms = app.get<FakeSmsAdapter>(SMS_PORT);
  });

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  afterEach(() => {
    // Past every OTP and recovery window of the previous test.
    clock.advance(2 * 60 * 60 * 1000);
  });

  describe('/me', () => {
    it('reads and changes the profile, lists tenants and gives permissions for X-Tenant-Id', async () => {
      const o = await owner();
      const me = await as(o, null).get('/api/v1/me').expect(200);
      expect(me.body.data).toEqual({
        id: o.userId,
        mobile: o.mobile,
        name: 'মালিক',
        language: 'bn',
        numerals: 'BN',
        highContrast: false,
        quietHours: null,
      });

      const patched = await as(o, null)
        .patch('/api/v1/me')
        .send({
          language: 'en',
          numerals: 'LATN',
          highContrast: true,
          quietHours: { start: '22:00', end: '06:00' },
        })
        .expect(200);
      expect(patched.body.data).toMatchObject({
        language: 'en',
        numerals: 'LATN',
        highContrast: true,
        quietHours: { start: '22:00', end: '06:00' },
      });
      await as(o, null)
        .patch('/api/v1/me')
        .send({ quietHours: { start: '25:00', end: '06:00' } })
        .expect(400);

      const tenants = await as(o, null).get('/api/v1/me/tenants').expect(200);
      expect(tenants.body.data).toEqual([
        {
          id: o.tenantId,
          type: 'FARM',
          name: 'মদিনা খামার',
          status: 'ACTIVE',
          role: 'OWNER',
          access: 'MEMBER',
          canViewFinance: true,
          farms: null,
          expiresAt: null,
        },
      ]);

      await as(o, null).get('/api/v1/me/permissions').expect(400);
      const perms = await as(o).get('/api/v1/me/permissions').expect(200);
      expect(perms.body.data.role).toBe('OWNER');
      expect(perms.body.data.capabilities).toEqual(
        expect.arrayContaining(['user.manage', 'user.view', 'finance.view']),
      );
      expect(perms.body.data.farms).toBeNull();
    });

    it('lists devices and revokes one, which ends its session at once', async () => {
      const o = await owner();
      const second = await login(o.mobile);
      const devices = await as(o, null).get('/api/v1/me/devices').expect(200);
      expect(devices.body.data).toHaveLength(2);
      expect(
        (devices.body.data as { id: string; current: boolean }[]).find((d) => d.id === o.deviceId)?.current,
      ).toBe(true);

      await as(o, null).delete(`/api/v1/me/devices/${second.deviceId}`).expect(204);
      await as(second, null).get('/api/v1/me').expect(401);
      await as(o, null).get('/api/v1/me').expect(200);
      await as(o, null).delete(`/api/v1/me/devices/${uuid7()}`).expect(404);
      await as(o, null).delete('/api/v1/me/devices/not-a-uuid').expect(404);
    });
  });

  describe('invitations (FR-USR-03)', () => {
    it('lets a new number join through the SMS link with the invited role and farms only', async () => {
      const o = await owner();
      const w = await invitedMember(o, 'WORKER', [farmOf(o)]);
      expect(w.tenantId).toBe(o.tenantId);

      const tenants = await as(w, null).get('/api/v1/me/tenants').expect(200);
      expect(tenants.body.data).toEqual([
        expect.objectContaining({
          id: o.tenantId,
          role: 'WORKER',
          access: 'MEMBER',
          canViewFinance: false,
          farms: [{ farmId: farmOf(o), unitIds: null }],
        }),
      ]);
      const perms = await as(w).get('/api/v1/me/permissions').expect(200);
      expect(perms.body.data.capabilities).toContain('daily.create');
      expect(perms.body.data.capabilities).not.toContain('user.view');
      await as(w).get('/api/v1/users').expect(403);
    });

    it('refuses duplicates, a used link, another number and the wrong roles', async () => {
      const o = await owner();
      const mobile = nextMobile();
      await invite(o, { mobile, role: 'WORKER' }).expect(201);
      const dup = await invite(o, { mobile, role: 'MANAGER' }).expect(400);
      expect(dup.body.error.details).toEqual([{ field: 'mobile', issue: 'alreadyInvited' }]);
      const self = await invite(o, { mobile: o.mobile, role: 'WORKER' }).expect(400);
      expect(self.body.error.details).toEqual([{ field: 'mobile', issue: 'alreadyMember' }]);
      await invite(o, { mobile: nextMobile(), role: 'OWNER' }).expect(400);
      await invite(o, { mobile: nextMobile(), role: 'SUPER_ADMIN' }).expect(400);
      const finance = await invite(o, { mobile: nextMobile(), role: 'WORKER', canViewFinance: true }).expect(
        400,
      );
      expect(finance.body.error.details).toEqual([{ field: 'canViewFinance', issue: 'managerOnly' }]);
      const unknown = uuid7();
      const units = await invite(o, { mobile: nextMobile(), role: 'WORKER', unitIds: [unknown] }).expect(400);
      expect(units.body.error.details).toEqual([{ field: 'unitIds', issue: 'notInFarms', ids: [unknown] }]);
      // A farm that does not exist and a farm of another tenant look the same.
      const elsewhere = farmOf(await owner());
      const farms = await invite(o, {
        mobile: nextMobile(),
        role: 'WORKER',
        farmIds: [farmOf(o), unknown, elsewhere],
      }).expect(400);
      expect(farms.body.error.details).toEqual([
        { field: 'farmIds', issue: 'notFound', ids: [unknown, elsewhere] },
      ]);

      // Someone else's number cannot use the link: 404, as for an unknown token.
      const token = lastInviteToken(mobile);
      const stranger = await owner();
      await as(stranger, null).post(`/api/v1/invitations/${token}/accept`).expect(404);
      await as(stranger, null).post('/api/v1/invitations/inv_unknown/accept').expect(404);
    });

    it('lets a registered number accept while signed in; the link then counts as used', async () => {
      const o = await owner();
      const other = await owner();
      await invite(o, { mobile: other.mobile, role: 'MANAGER', farmIds: [farmOf(o), farmOf(o, 1)] }).expect(
        201,
      );
      const token = lastInviteToken(other.mobile);

      const accepted = await as(other, null).post(`/api/v1/invitations/${token}/accept`).expect(200);
      expect(accepted.body.data).toEqual({
        id: o.tenantId,
        type: 'FARM',
        name: 'মদিনা খামার',
        role: 'MANAGER',
      });
      const again = await as(other, null).post(`/api/v1/invitations/${token}/accept`).expect(400);
      expect(again.body.error.details).toEqual([{ field: 'token', issue: 'used' }]);

      const tenants = await as(other, null).get('/api/v1/me/tenants').expect(200);
      expect((tenants.body.data as { role: string }[]).map((t) => t.role).sort()).toEqual([
        'MANAGER',
        'OWNER',
      ]);

      // A manager reads the team but cannot invite (user.view without user.manage).
      const team = await as(other, o.tenantId).get('/api/v1/users').expect(200);
      expect((team.body.data as { role: string }[]).map((m) => m.role).sort()).toEqual(['MANAGER', 'OWNER']);
      await as(other, o.tenantId)
        .post('/api/v1/users/invitations')
        .send({ mobile: nextMobile(), role: 'WORKER', farmIds: [] })
        .expect(403);
    });

    it('rolls the signup back when a new number uses another number’s link', async () => {
      const o = await owner();
      const invited = nextMobile();
      await invite(o, { mobile: invited, role: 'WORKER' }).expect(201);
      const token = lastInviteToken(invited);

      const outsider = nextMobile();
      const verified = await verify(outsider, uuid7());
      const signupToken = verified.body.data.signupToken as string;
      await api()
        .post(`/api/v1/invitations/${token}/signup`)
        .send({ signupToken, name: 'x', language: 'bn', numerals: 'BN' })
        .expect(404);
      // Nothing was created: the same signup token still makes a normal account.
      await api()
        .post('/api/v1/auth/signup')
        .send({
          signupToken,
          name: 'x',
          language: 'bn',
          numerals: 'BN',
          tenantType: 'FARM',
          tenantName: 'নতুন খামার',
          acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
        })
        .expect(201);
    });

    it('expires the link after 7 days', async () => {
      const o = await owner();
      const other = await owner();
      await invite(o, { mobile: other.mobile, role: 'WORKER' }).expect(201);
      const token = lastInviteToken(other.mobile);
      clock.advance(7 * 24 * 60 * 60 * 1000 + 1000);
      const fresh = await login(other.mobile);
      const expired = await as(fresh, null).post(`/api/v1/invitations/${token}/accept`).expect(400);
      expect(expired.body.error.details).toEqual([{ field: 'token', issue: 'expired' }]);
    });

    it('stops at 20 invitations a day', async () => {
      const o = await owner();
      for (let i = 0; i < 20; i += 1) await invite(o, { mobile: nextMobile(), role: 'WORKER' }).expect(201);
      const res = await invite(o, { mobile: nextMobile(), role: 'WORKER' }).expect(429);
      expect(res.body.error.details).toEqual([{ issue: 'invitationsPerDay', limit: 20 }]);
    });
  });

  describe('team (FR-USR-05)', () => {
    it('lists members and pending invitations, deactivates and reactivates a member', async () => {
      const o = await owner();
      const w = await invitedMember(o);
      const pending = nextMobile();
      await invite(o, { mobile: pending, role: 'ACCOUNTANT' }).expect(201);

      const team = await as(o).get('/api/v1/users').expect(200);
      const rows = (team.body.data as { status: string; role: string }[]).map((m) => `${m.role}:${m.status}`);
      // Members first (in join order), then pending invitations.
      expect(rows.slice(0, 2).sort()).toEqual(['OWNER:ACTIVE', 'WORKER:ACTIVE']);
      expect(rows[2]).toBe('ACCOUNTANT:INVITED');

      const off = await as(o).post(`/api/v1/users/${w.userId}/deactivate`).expect(200);
      expect(off.body.data.status).toBe('DEACTIVATED');
      const blocked = await as(w).get('/api/v1/me/permissions').expect(403);
      expect(blocked.body.error.details).toEqual([{ field: 'X-Tenant-Id', issue: 'notAMember' }]);
      // History stays: the member is still listed, and their own account still works.
      await as(w, null).get('/api/v1/me').expect(200);

      await as(o).post(`/api/v1/users/${w.userId}/reactivate`).expect(200);
      await as(w).get('/api/v1/me/permissions').expect(200);

      const self = await as(o).post(`/api/v1/users/${o.userId}/deactivate`).expect(400);
      expect(self.body.error.details).toEqual([{ field: 'userId', issue: 'self' }]);
      const stranger = await owner();
      await as(o).post(`/api/v1/users/${stranger.userId}/deactivate`).expect(404);
      await as(w).post(`/api/v1/users/${o.userId}/deactivate`).expect(403);
    });

    it('revokes a member’s device', async () => {
      const o = await owner();
      const w = await invitedMember(o);
      await as(o).delete(`/api/v1/users/${w.userId}/devices/${w.deviceId}`).expect(204);
      await as(w, null).get('/api/v1/me').expect(401);
      await as(o).delete(`/api/v1/users/${w.userId}/devices/${uuid7()}`).expect(404);
    });
  });

  describe('recovery codes and lockout (FR-USR-04, FR-USR-08, AC-22)', () => {
    const redeem = (mobile: string, code: string, ip = '10.20.0.1') =>
      api()
        .post('/api/v1/auth/recovery-code/redeem')
        .set('X-Forwarded-For', ip)
        .send({ mobile, code, deviceId: uuid7(), deviceName: 'Walton' });

    it('logs a member in once with the owner’s code', async () => {
      const o = await owner();
      const w = await invitedMember(o);
      const issued = await as(o).post(`/api/v1/users/${w.userId}/recovery-codes`).expect(201);
      expect(issued.body.data).toEqual({
        code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{8}$/),
        expiresAt: expect.any(String),
        expiresInSec: 600,
      });
      const code = issued.body.data.code as string;
      const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;

      const res = await redeem(w.mobile, typed, nextIp()).expect(200);
      expect(res.body.data.user.id).toBe(w.userId);
      expect(res.body.data.tenants).toEqual([expect.objectContaining({ id: o.tenantId, role: 'WORKER' })]);
      const used = await redeem(w.mobile, code, nextIp()).expect(400);
      expect(used.body.error.code).toBe('OTP_INVALID');

      await as(o).post(`/api/v1/users/${o.userId}/recovery-codes`).expect(400);
      await as(w).post(`/api/v1/users/${o.userId}/recovery-codes`).expect(403);
    });

    it('expires the code after 10 minutes', async () => {
      const o = await owner();
      const w = await invitedMember(o);
      const issued = await as(o).post(`/api/v1/users/${w.userId}/recovery-codes`).expect(201);
      clock.advance(10 * 60 * 1000 + 1000);
      await redeem(w.mobile, issued.body.data.code as string, nextIp()).expect(400);
    });

    it('locks the account for 15 minutes after 5 wrong codes, for OTP login too', async () => {
      const o = await owner();
      const w = await invitedMember(o);
      for (let i = 0; i < 4; i += 1) {
        const res = await redeem(w.mobile, 'AAAAAAAA', nextIp()).expect(400);
        expect(res.body.error.code).toBe('OTP_INVALID');
      }
      const locked = await redeem(w.mobile, 'AAAAAAAA', nextIp()).expect(423);
      expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
      expect(locked.body.error.details).toEqual([{ issue: 'lockedUntil', until: expect.any(String) }]);

      // A correct OTP does not help while locked, and the OTP stays unused.
      const otpRequestId = await requestOtp(w.mobile);
      const code = lastOtp(w.mobile);
      await api()
        .post('/api/v1/auth/otp/verify')
        .send({ otpRequestId, code, deviceId: w.deviceId })
        .expect(423);

      clock.advance(15 * 60 * 1000);
      await api()
        .post('/api/v1/auth/otp/verify')
        .send({ otpRequestId: await requestOtp(w.mobile), code: lastOtp(w.mobile), deviceId: w.deviceId })
        .expect(200);
    });

    it('counts wrong OTP codes towards the lockout and resets the count on success', async () => {
      const o = await owner();
      const otpRequestId = await requestOtp(o.mobile);
      for (let i = 0; i < 4; i += 1) {
        await api()
          .post('/api/v1/auth/otp/verify')
          .send({ otpRequestId, code: '000000', deviceId: o.deviceId })
          .expect(400);
      }
      // A success before the fifth failure resets the count.
      await login(o.mobile, o.deviceId);
      clock.advance(10 * 60 * 1000); // past the 3-per-10-minutes OTP limit of this number
      const next = await requestOtp(o.mobile);
      for (let i = 0; i < 4; i += 1) {
        await api()
          .post('/api/v1/auth/otp/verify')
          .send({ otpRequestId: next, code: '000000', deviceId: o.deviceId })
          .expect(400);
      }
      const fifth = await api()
        .post('/api/v1/auth/otp/verify')
        .send({ otpRequestId: next, code: '000000', deviceId: o.deviceId })
        .expect(423);
      expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');
    });

    it('allows 10 redeem attempts per IP per 15 minutes', async () => {
      const ip = '10.30.0.1';
      for (let i = 0; i < 10; i += 1) await redeem(nextMobile(), 'AAAAAAAA', ip).expect(400);
      const limited = await redeem(nextMobile(), 'AAAAAAAA', ip).expect(429);
      expect(limited.body.error.details).toEqual([
        { issue: 'retryAfter', retryAfterSec: expect.any(Number) },
      ]);
      clock.advance(15 * 60 * 1000 + 1000);
      await redeem(nextMobile(), 'AAAAAAAA', ip).expect(400);
    });
  });

  describe('access grants (FR-USR-06)', () => {
    const grant = (o: Session, body: Record<string, unknown>) =>
      as(o)
        .post('/api/v1/access-grants')
        .send({
          role: 'VET',
          farmIds: [farmOf(o)],
          expiresAt: new Date(clock.now().getTime() + 7 * 86_400_000).toISOString(),
          ...body,
        });

    it('lets a vet into the chosen farms until revoked', async () => {
      const o = await owner();
      const vet = await owner();
      const created = await grant(o, { mobile: vet.mobile }).expect(201);
      expect(created.body.data).toMatchObject({
        granteeUserId: vet.userId,
        role: 'VET',
        farmIds: [farmOf(o)],
        status: 'ACTIVE',
      });

      const tenants = await as(vet, null).get('/api/v1/me/tenants').expect(200);
      expect(tenants.body.data[1]).toMatchObject({
        id: o.tenantId,
        role: 'VET',
        access: 'GRANT',
        canViewFinance: false,
        farms: [{ farmId: farmOf(o), unitIds: null }],
      });
      const perms = await as(vet, o.tenantId).get('/api/v1/me/permissions').expect(200);
      expect(perms.body.data.role).toBe('VET');
      expect(perms.body.data.capabilities).toContain('health.prescribe');
      expect(perms.body.data.capabilities).not.toContain('finance.view');
      await as(vet, o.tenantId).get('/api/v1/users').expect(403);

      const list = await as(o).get('/api/v1/access-grants').expect(200);
      expect(list.body.data).toHaveLength(1);
      await as(o)
        .delete(`/api/v1/access-grants/${created.body.data.id as string}`)
        .expect(204);
      await as(vet, o.tenantId).get('/api/v1/me/permissions').expect(403);
      const after = await as(o).get('/api/v1/access-grants').expect(200);
      expect(after.body.data[0].status).toBe('REVOKED');
    });

    it('ends by itself at expiry', async () => {
      const o = await owner();
      const vet = await owner();
      const expiresAt = new Date(clock.now().getTime() + 60 * 60 * 1000).toISOString();
      const created = await grant(o, { mobile: vet.mobile, expiresAt }).expect(201);
      expect(created.body.data.status).toBe('EXPIRING_SOON');
      await as(vet, o.tenantId).get('/api/v1/me/permissions').expect(200);
      clock.advance(60 * 60 * 1000);
      const again = await login(vet.mobile);
      await as(again, o.tenantId).get('/api/v1/me/permissions').expect(403);
    });

    it('needs an account, refuses members and duplicates, and caps the length at 90 days', async () => {
      const o = await owner();
      const vet = await owner();
      const w = await invitedMember(o);
      const issue = async (body: Record<string, unknown>): Promise<unknown> =>
        (await grant(o, body).expect(400)).body.error.details;

      expect(await issue({ mobile: nextMobile() })).toEqual([{ field: 'mobile', issue: 'noAccount' }]);
      expect(await issue({ mobile: w.mobile })).toEqual([{ field: 'mobile', issue: 'alreadyMember' }]);
      expect(
        await issue({
          mobile: vet.mobile,
          expiresAt: new Date(clock.now().getTime() + 91 * 86_400_000).toISOString(),
        }),
      ).toEqual([{ field: 'expiresAt', issue: 'tooLong', maxDays: 90 }]);
      expect(await issue({ mobile: vet.mobile, expiresAt: clock.now().toISOString() })).toEqual([
        { field: 'expiresAt', issue: 'notInFuture', maxDays: 90 },
      ]);
      await grant(o, { mobile: vet.mobile, role: 'WORKER' }).expect(400);
      expect(await issue({ mobile: vet.mobile, farmIds: [farmOf(vet)] })).toEqual([
        { field: 'farmIds', issue: 'notFound', ids: [farmOf(vet)] },
      ]);
      await grant(o, { mobile: vet.mobile }).expect(201);
      expect(await issue({ mobile: vet.mobile })).toEqual([{ field: 'mobile', issue: 'alreadyGranted' }]);
      await as(w).post('/api/v1/access-grants').send({}).expect(403);
      await as(o).delete(`/api/v1/access-grants/${uuid7()}`).expect(404);
    });
  });
});
