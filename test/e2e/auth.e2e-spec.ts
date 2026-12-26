import { generateKeyPairSync } from 'node:crypto';

import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { verifyJwt } from '../../src/modules/identity/security/jwt';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/**
 * B09 end to end against a real database (APIEndpoint §3, NFR-SEC-01/03, FR-TEN-01/08): OTP login,
 * signup, rate limits, rotation and reuse detection, device binding and the web cookie.
 */
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: string): string => k.replace(/\n/g, '\\n');

let seq = 0;
/** A fresh BD number and client IP per test, so limits from one test never leak into another. */
const fresh = (): { mobile: string; ip: string } => {
  seq += 1;
  return { mobile: `+8801812${String(seq).padStart(6, '0')}`, ip: `10.9.0.${seq}` };
};

describe('Auth (B09) over HTTP', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: NestExpressApplication;
  let sms: FakeSmsAdapter;
  const clock = new FixedClock('2026-12-26T06:00:00Z');

  const api = () => request(app.getHttpServer());
  const codeFor = (mobile: string): string => {
    const text = sms.lastTo(mobile)?.text ?? '';
    const match = /KhamarPro code: (\d{6})/.exec(text);
    if (!match?.[1]) throw new Error(`no OTP sent to ${mobile}`);
    return match[1];
  };
  const requestOtp = (mobile: string, ip: string, purpose = 'LOGIN') =>
    api().post('/api/v1/auth/otp/request').set('X-Forwarded-For', ip).send({ mobile, purpose });
  const verify = (otpRequestId: string, code: string, deviceId: string, client?: string) => {
    const req = api().post('/api/v1/auth/otp/verify');
    if (client) req.set('X-Client', client);
    return req.send({ otpRequestId, code, deviceId, deviceName: 'Symphony Z60' });
  };
  const signupBody = (signupToken: string) => ({
    signupToken,
    name: 'রহিম উদ্দিন',
    language: 'bn',
    numerals: 'BN',
    tenantType: 'FARM',
    tenantName: 'মদিনা খামার',
    acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
  });

  /** Signs a new number up and returns its tokens. */
  async function signUp(deviceId = uuid7()): Promise<{ mobile: string; body: Record<string, unknown> }> {
    const { mobile, ip } = fresh();
    const otp = await requestOtp(mobile, ip).expect(200);
    const verified = await verify(otp.body.data.otpRequestId, codeFor(mobile), deviceId).expect(200);
    const res = await api()
      .post('/api/v1/auth/signup')
      .send(signupBody(verified.body.data.signupToken))
      .expect(201);
    return { mobile, body: res.body.data };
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
    }));
    sms = app.get<FakeSmsAdapter>(SMS_PORT);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
  });

  afterEach(() => {
    // Each test starts past every window of the previous one.
    clock.advance(2 * 60 * 60 * 1000);
  });

  it('signs up a new number: OTP → signup token → tenant, owner membership and tokens', async () => {
    const { mobile, ip } = fresh();
    const otp = await requestOtp(mobile, ip).expect(200);
    expect(otp.body.data).toEqual({
      otpRequestId: expect.any(String),
      expiresInSec: 300,
      resendAfterSec: 60,
      channel: 'SMS',
    });

    const deviceId = uuid7();
    const verified = await verify(otp.body.data.otpRequestId, codeFor(mobile), deviceId).expect(200);
    expect(verified.body.data).toEqual({ signupToken: expect.stringMatching(/^st_/), isNewUser: true });

    const res = await api()
      .post('/api/v1/auth/signup')
      .send(signupBody(verified.body.data.signupToken))
      .expect(201);
    const data = res.body.data;
    expect(data).toEqual({
      accessToken: expect.any(String),
      accessExpiresIn: 900,
      refreshToken: expect.stringMatching(/^rt_/),
      refreshExpiresIn: 30 * 24 * 60 * 60,
      user: { id: expect.any(String), name: 'রহিম উদ্দিন', language: 'bn' },
      tenants: [{ id: expect.any(String), type: 'FARM', name: 'মদিনা খামার', role: 'OWNER' }],
    });

    const [tenant] = await admin.$queryRawUnsafe<{ data_ownership_version: string }[]>(
      `SELECT data_ownership_version FROM tenant WHERE id = $1::uuid`,
      data.tenants[0].id,
    );
    expect(tenant?.data_ownership_version).toBe(DATA_OWNERSHIP_VERSION);
    const [user] = await admin.$queryRawUnsafe<{ mobile: string; prefs: unknown }[]>(
      `SELECT mobile, prefs FROM app_user WHERE id = $1::uuid`,
      data.user.id,
    );
    expect(user).toEqual({ mobile, prefs: { numerals: 'BN' } });

    // The access token: RS256, kid, sub/sid/did and no roles (SecurityAndAccessControl §2.3).
    const claims = verifyJwt(data.accessToken, keys.publicKey, {
      kid: 'test',
      issuer: 'khamarpro',
      audience: 'khamarpro-api',
      nowSec: Math.floor(clock.now().getTime() / 1000),
    });
    expect(claims).toMatchObject({ sub: data.user.id, did: deviceId, sid: expect.any(String) });
    expect(claims.exp - claims.iat).toBe(900);
    expect(claims).not.toHaveProperty('role');

    // The signup token works once.
    await api().post('/api/v1/auth/signup').send(signupBody(verified.body.data.signupToken)).expect(401);
  });

  it('logs a known number in with its tenants, and answers OTP requests the same for known and new numbers', async () => {
    const { mobile } = await signUp();
    clock.advance(2 * 60 * 60 * 1000);
    const other = fresh();
    const known = await requestOtp(mobile, other.ip).expect(200);
    const unknown = await requestOtp(fresh().mobile, fresh().ip).expect(200);
    expect(Object.keys(known.body.data).sort()).toEqual(Object.keys(unknown.body.data).sort());

    const res = await verify(known.body.data.otpRequestId, codeFor(mobile), uuid7()).expect(200);
    expect(res.body.data.user.name).toBe('রহিম উদ্দিন');
    expect(res.body.data.tenants).toEqual([expect.objectContaining({ type: 'FARM', role: 'OWNER' })]);
    expect(res.body.data).not.toHaveProperty('signupToken');
  });

  it('accepts the local number form and refuses a non-BD number', async () => {
    const { ip } = fresh();
    await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', ip)
      .send({ mobile: '01712-000999', purpose: 'LOGIN' })
      .expect(200);
    expect(sms.lastTo('+8801712000999')).toBeDefined();
    const bad = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', ip)
      .send({ mobile: '+14155550100', purpose: 'LOGIN' })
      .expect(400);
    expect(bad.body.error).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ field: 'mobile', issue: 'isBdMobile' }],
    });
  });

  it('limits OTPs: 60 s between sends, 3 per number per 10 min, 10 per IP per hour', async () => {
    const { mobile, ip } = fresh();
    await requestOtp(mobile, ip).expect(200);
    const tooSoon = await requestOtp(mobile, ip).expect(429);
    expect(tooSoon.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      details: [{ issue: 'retryAfter', retryAfterSec: 60 }],
    });
    clock.advance(61_000);
    await requestOtp(mobile, ip).expect(200);
    clock.advance(61_000);
    await requestOtp(mobile, ip).expect(200);
    clock.advance(61_000);
    const fourth = await requestOtp(mobile, ip).expect(429);
    expect(fourth.body.error.details[0].retryAfterSec).toBe(600 - 3 * 61);

    clock.advance(11 * 60 * 1000);
    const sharedIp = fresh().ip;
    for (let i = 0; i < 10; i++) await requestOtp(fresh().mobile, sharedIp).expect(200);
    await requestOtp(fresh().mobile, sharedIp).expect(429);
  });

  it('counts wrong codes: 5 end the OTP, even the right code is refused after that', async () => {
    const { mobile, ip } = fresh();
    const otp = await requestOtp(mobile, ip).expect(200);
    const id = otp.body.data.otpRequestId;
    const right = codeFor(mobile);
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const res = await verify(id, wrong, uuid7()).expect(400);
      expect(res.body.error.code).toBe('OTP_INVALID');
    }
    const [row] = await admin.$queryRawUnsafe<{ attempts: number }[]>(
      `SELECT attempts FROM otp_request WHERE id = $1::uuid`,
      id,
    );
    expect(row?.attempts).toBe(5);
    expect((await verify(id, right, uuid7()).expect(400)).body.error.code).toBe('OTP_INVALID');
  });

  it('expires an OTP after 300 s and never accepts one twice', async () => {
    const a = fresh();
    const expiring = await requestOtp(a.mobile, a.ip).expect(200);
    clock.advance(301_000);
    const expired = await verify(expiring.body.data.otpRequestId, codeFor(a.mobile), uuid7()).expect(400);
    expect(expired.body.error).toMatchObject({ code: 'OTP_EXPIRED', messageEn: expect.any(String) });

    const b = fresh();
    const once = await requestOtp(b.mobile, b.ip).expect(200);
    await verify(once.body.data.otpRequestId, codeFor(b.mobile), uuid7()).expect(200);
    await verify(once.body.data.otpRequestId, codeFor(b.mobile), uuid7()).expect(400);
  });

  it('refuses a signup that has not accepted the current data-ownership statement', async () => {
    const { mobile, ip } = fresh();
    const otp = await requestOtp(mobile, ip).expect(200);
    const verified = await verify(otp.body.data.otpRequestId, codeFor(mobile), uuid7()).expect(200);
    const res = await api()
      .post('/api/v1/auth/signup')
      .send({ ...signupBody(verified.body.data.signupToken), acceptedDataOwnershipVersion: '2025-01-01' })
      .expect(400);
    expect(res.body.error.details).toEqual([
      { field: 'acceptedDataOwnershipVersion', issue: 'notCurrent', current: DATA_OWNERSHIP_VERSION },
    ]);
    // Nothing was created; the token still works for a correct signup.
    await api().post('/api/v1/auth/signup').send(signupBody(verified.body.data.signupToken)).expect(201);
  });

  it('rotates refresh tokens and revokes the device on reuse (REFRESH_REUSED)', async () => {
    const deviceId = uuid7();
    const { body } = await signUp(deviceId);
    const first = body['refreshToken'] as string;

    const rotated = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first, deviceId })
      .expect(200);
    const second = rotated.body.data.refreshToken as string;
    expect(second).toMatch(/^rt_/);
    expect(second).not.toBe(first);

    // Another install presenting the token is refused, and the session survives.
    await api().post('/api/v1/auth/refresh').send({ refreshToken: second, deviceId: uuid7() }).expect(401);

    const reused = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first, deviceId })
      .expect(401);
    expect(reused.body.error.code).toBe('REFRESH_REUSED');
    // Reuse ended the whole family: the newest token is dead too.
    const dead = await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: second, deviceId })
      .expect(401);
    expect(dead.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('expires a refresh token after 30 days without use', async () => {
    const deviceId = uuid7();
    const { body } = await signUp(deviceId);
    clock.advance(30 * 24 * 60 * 60 * 1000 + 1000);
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: body['refreshToken'], deviceId })
      .expect(401);
  });

  it('keeps the web refresh token in an HttpOnly cookie on /api/v1/auth', async () => {
    const { mobile } = await signUp();
    clock.advance(2 * 60 * 60 * 1000);
    const { ip } = fresh();
    const otp = await requestOtp(mobile, ip).expect(200);
    const deviceId = uuid7();
    const res = await verify(otp.body.data.otpRequestId, codeFor(mobile), deviceId, 'web').expect(200);
    expect(res.body.data).not.toHaveProperty('refreshToken');
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const cookie = cookies.find((c) => c.startsWith('kp_refresh='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

    const pair = cookie?.split(';')[0] ?? '';
    const refreshed = await api()
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'web')
      .set('Cookie', pair)
      .send({ deviceId })
      .expect(200);
    expect(refreshed.body.data).not.toHaveProperty('refreshToken');
    expect(refreshed.body.data.accessToken).toEqual(expect.any(String));
    // Without the cookie or a body token there is nothing to refresh.
    await api().post('/api/v1/auth/refresh').send({ deviceId }).expect(401);
  });
});
