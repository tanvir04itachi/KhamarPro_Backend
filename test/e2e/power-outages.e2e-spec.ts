import { generateKeyPairSync } from 'node:crypto';

import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { seedCatalog } from '../../prisma/seed/catalog';
import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/**
 * B16 end to end on a real database (APIEndpoint §9.3; FR-DLY-13; M-123, W-70). Now is 01:00 on
 * 28 December 2026 in Dhaka.
 */
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: string): string => k.replace(/\n/g, '\\n');

interface Account {
  readonly userId: string;
  readonly mobile: string;
  readonly tenantId: string;
  readonly token: string;
}

const FARM = { name: 'মদিনা পোল্ট্রি', type: 'MIXED', district: 'গাজীপুর', upazila: 'শ্রীপুর' };
const BROILER = '0193d000-0001-7000-8000-000000000001';
const SHED = { name: 'শেড ১', type: 'SHED', capacity: 1200, area: { value: '1200', unit: 'SQFT' } };

describe('Power outages (B16) over HTTP', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: NestExpressApplication;
  let sms: FakeSmsAdapter;
  // 01:00 on 28 December in Dhaka, still the 27th in UTC.
  const clock = new FixedClock('2026-12-27T19:00:00Z');
  let seq = 0;

  let owner: Account;
  let manager: Account;
  let worker: Account;
  let stranger: Account;
  let accountant: Account;
  let limited: Account;
  let second: Account;
  let farmId: string;
  let limitedUnit: string;
  let batch: Data;
  let limitedBatch: Data;

  const api = () => request(app.getHttpServer());
  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (who: Account, method: Method, path: string, tenantId = owner.tenantId): request.Test =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${who.token}`).set('X-Tenant-Id', tenantId);

  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801816${String(seq).padStart(6, '0')}`;
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.16.0.${seq}`)
      .send({ mobile, purpose: 'SIGNUP' })
      .expect(200);
    const code = /KhamarPro code: (\d{6})/.exec(sms.lastTo(mobile)?.text ?? '')?.[1] ?? '';
    const verified = await api()
      .post('/api/v1/auth/otp/verify')
      .send({ otpRequestId: otp.body.data.otpRequestId, code, deviceId: uuid7() })
      .expect(200);
    const res = await api()
      .post('/api/v1/auth/signup')
      .send({
        signupToken: verified.body.data.signupToken,
        name: `User ${seq}`,
        language: 'bn',
        numerals: 'BN',
        tenantType: 'FARM',
        tenantName: `Tenant ${seq}`,
        acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
      })
      .expect(201);
    const d = res.body.data;
    return { userId: d.user.id, mobile, tenantId: d.tenants[0].id, token: d.accessToken };
  }

  const invite = (body: Record<string, unknown>) => call(owner, 'post', '/users/invitations').send(body);

  /** Invites a registered account through the real endpoints (B11) and accepts. */
  async function join(who: Account, role: string, farmIds: string[], unitIds: string[] = []): Promise<void> {
    await invite({ mobile: who.mobile, role, farmIds, unitIds }).expect(201);
    await accept(who);
  }
  const accept = async (who: Account): Promise<void> => {
    const token = /\/invite\/(inv_[A-Za-z0-9_-]+)/.exec(sms.lastTo(who.mobile)?.text ?? '')?.[1] ?? '';
    await api()
      .post(`/api/v1/invitations/${token}/accept`)
      .set('Authorization', `Bearer ${who.token}`)
      .expect(200);
  };

  const newFarm = async (body: Record<string, unknown> = {}): Promise<string> =>
    (
      await call(owner, 'post', '/farms')
        .send({ ...FARM, ...body })
        .expect(201)
    ).body.data.id as string;
  const newUnit = async (farm: string, body: Record<string, unknown> = {}): Promise<string> =>
    (
      await call(owner, 'post', `/farms/${farm}/units`)
        .send({ ...SHED, ...body })
        .expect(201)
    ).body.data.id as string;

  /** Placed 18 days before the test clock. */
  const placed = (unitId: string, body: Record<string, unknown> = {}): Record<string, unknown> => ({
    farmId,
    unitId,
    speciesId: BROILER,
    startDate: '2026-12-10',
    initialQty: 1000,
    initialAvgWeightKg: '0.042',
    unitCost: '40',
    extraCosts: [{ category: 'TRANSPORT', amount: '800' }],
    ...body,
  });
  type Data = Record<string, unknown> & { id: string; code: string; version: number };
  const newBatch = async (unitId?: string, body: Record<string, unknown> = {}): Promise<Data> =>
    (
      await call(owner, 'post', '/batches')
        .send(placed(unitId ?? (await newUnit(farmId)), body))
        .expect(201)
    ).body.data as Data;
  type Body = Record<string, unknown>;
  type Outage = Body & { id: string; version: number; batches: Body[] };
  /** A Dhaka time. */
  const at = (text: string): string => `${text}:00+06:00`;
  const post = (who: Account, farm: string, body: Body): request.Test =>
    call(who, 'post', `/farms/${farm}/power-outages`).send(body);
  const record = async (who: Account, farm: string, body: Body): Promise<Outage> =>
    (await post(who, farm, body).expect(201)).body.data as Outage;
  const patch = (who: Account, outage: Outage, body: Body): request.Test =>
    call(who, 'patch', `/power-outages/${outage.id}`).send({ version: outage.version, ...body });
  const read = async (who: Account, farm: string, query = ''): Promise<{ data: Outage[]; meta: Body }> =>
    (await call(who, 'get', `/farms/${farm}/power-outages${query}`).expect(200)).body as {
      data: Outage[];
      meta: Body;
    };
  /** The 27th, 11:30 to 14:30, two generator hours and four litres. */
  const CUT = {
    startAt: at('2026-12-27T11:30'),
    endAt: at('2026-12-27T14:30'),
    generatorMinutes: 120,
    fuelLitres: '4',
    fuelCost: '440',
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    await seedCatalog(admin);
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
    owner = await signUp();
    manager = await signUp();
    worker = await signUp();
    accountant = await signUp();
    limited = await signUp();
    second = await signUp();
    stranger = await signUp();
    farmId = await newFarm();
    limitedUnit = await newUnit(farmId);
    batch = await newBatch(undefined, { initialQty: 1000 });
    limitedBatch = await newBatch(limitedUnit, { initialQty: 1000 });
    await join(manager, 'MANAGER', [farmId]);
    await join(worker, 'WORKER', [farmId]);
    await join(second, 'WORKER', [farmId]);
    await join(accountant, 'ACCOUNTANT', [farmId]);
    await join(limited, 'MANAGER', [farmId], [limitedUnit]);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('records an outage and shares the fuel cost by population-days (M-123)', async () => {
    // 500 of the first batch are gone since the 26th, so on the 27th it is 500 to 1000 birds.
    await call(owner, 'post', `/batches/${batch.id}/daily-records`)
      .send({ recordDate: '2026-12-26', mortality: 500 })
      .expect(201);
    const outage = await record(owner, farmId, CUT);
    expect(outage).toMatchObject({
      farmId,
      startAt: '2026-12-27T05:30:00.000Z',
      endAt: '2026-12-27T08:30:00.000Z',
      durationMinutes: 180,
      generatorMinutes: 120,
      fuelLitres: '4.00',
      fuelCost: '440.00',
      batches: [
        { batchId: batch.id, code: batch.code, fuelCost: '146.67' },
        { batchId: limitedBatch.id, code: limitedBatch.code, fuelCost: '293.33' },
      ],
      recordedBy: { id: owner.userId },
      version: 1,
    });
    // The log does not change the batch cost: the expense ledger will (finance step).
    const kpis = await call(owner, 'get', `/batches/${batch.id}/kpis`).expect(200);
    expect(kpis.body.data.finance.costToDate).toBe('40800.00');
  });

  it('hides money without finance.view, and batches of units a member does not see (AC-12)', async () => {
    const [seen] = (await read(worker, farmId)).data;
    expect(seen).toMatchObject({ fuelLitres: '4.00', batches: [{ code: batch.code }, {}] });
    expect(JSON.stringify(seen)).not.toContain('fuelCost');
    const [part] = (await read(limited, farmId)).data;
    expect(part?.batches.map((b) => b['batchId'])).toEqual([limitedBatch.id]);
    const summary = await call(worker, 'get', `/farms/${farmId}/power-outages/summary`).expect(200);
    expect(summary.body.data).not.toHaveProperty('fuelCost');
    const [full] = (await read(accountant, farmId)).data;
    expect(full).toMatchObject({ fuelCost: '440.00' });
  });

  it('is started by one worker and ended by another, who may not correct it later', async () => {
    const going = await record(worker, farmId, { startAt: at('2026-12-27T23:00') });
    expect(going).toMatchObject({ endAt: null, durationMinutes: 120, generatorMinutes: 0, fuelLitres: null });
    const done = await patch(second, going, { endAt: at('2026-12-28T00:30'), fuelLitres: '2' }).expect(200);
    expect(done.body.data).toMatchObject({
      durationMinutes: 90,
      fuelLitres: '2.00',
      recordedBy: { id: worker.userId },
    });
    const now = done.body.data as Outage;
    const stale = await patch(worker, going, { generatorMinutes: 60 }).expect(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const theirs = await patch(second, now, { generatorMinutes: 60 }).expect(403);
    expect(theirs.body.error.details).toEqual([{ field: 'id', issue: 'notOwnEntry' }]);
    const own = await patch(worker, now, { endAt: at('2026-12-28T00:45'), fuelLitres: null }).expect(200);
    expect(own.body.data).toMatchObject({ durationMinutes: 105, fuelLitres: null });
    const same = await patch(worker, own.body.data as Outage, { endAt: at('2026-12-28T00:45') }).expect(200);
    expect(same.body.data.version).toBe(own.body.data.version);
    await patch(manager, same.body.data as Outage, { generatorMinutes: 30 }).expect(200);
  });

  it('records the same time only once, also in parallel', async () => {
    const farm = await newFarm();
    const cut = { startAt: at('2026-12-20T10:00'), endAt: at('2026-12-20T12:00') };
    const sent = await Promise.all([1, 2, 3].map(() => post(owner, farm, cut)));
    expect(sent.map((r) => r.status).sort()).toEqual([201, 400, 400]);
    const saved = (await read(owner, farm)).data[0] as Outage;
    const refused = sent.find((r) => r.status === 400);
    expect(refused?.body.error.details).toEqual([
      { field: 'startAt', issue: 'overlapsOutage', outageId: saved.id },
    ]);
    // One without an end runs into every later one; one that only touches is fine.
    await post(owner, farm, { startAt: at('2026-12-19T10:00') }).expect(400);
    const next = await record(owner, farm, { startAt: at('2026-12-20T12:00') });
    await patch(owner, next, { startAt: at('2026-12-20T11:59') }).expect(400);
    await post(owner, farm, { startAt: at('2026-12-27T10:00') }).expect(400);
  });

  it('stores a repeated client id once (FR-SYN-03)', async () => {
    const farm = await newFarm();
    const body = { ...CUT, id: uuid7() };
    const sent = await Promise.all([1, 2, 3].map(() => post(owner, farm, body)));
    expect(sent.map((r) => r.status)).toEqual([201, 201, 201]);
    expect((await read(owner, farm)).data).toHaveLength(1);
    const other = await post(owner, farm, { ...body, endAt: at('2026-12-27T14:31') }).expect(409);
    expect(other.body.error.code).toBe('DUPLICATE_CLIENT_ID');
  });

  it('lists newest first in pages, by the Dhaka day of the start, with totals (W-70)', async () => {
    const farm = await newFarm();
    const cuts = [
      ['2026-11-30T23:59', '2026-12-01T00:29', '1', '100'],
      ['2026-12-01T00:30', '2026-12-01T01:30', '2.5', '250.50'],
    ];
    for (const [start = '', end = '', fuelLitres, fuelCost] of cuts) {
      await record(owner, farm, {
        startAt: at(start),
        endAt: at(end),
        generatorMinutes: 20,
        fuelLitres,
        fuelCost,
      });
    }
    await record(owner, farm, { startAt: at('2026-12-28T00:00') });
    const first = await read(owner, farm, '?limit=2');
    expect(first.data.map((o) => o['durationMinutes'])).toEqual([60, 60]);
    const rest = await read(owner, farm, `?limit=2&cursor=${String(first.meta['nextCursor'])}`);
    expect(rest.data.map((o) => o['durationMinutes'])).toEqual([30]);
    expect(rest.meta['nextCursor']).toBeNull();
    // Nobody stood on this farm, so nobody carries the fuel.
    expect(rest.data[0]).toMatchObject({ fuelCost: '100.00', batches: [] });

    const december = '?from=2026-12-01&to=2026-12-31';
    expect((await read(owner, farm, december)).data).toHaveLength(2);
    const total = await call(owner, 'get', `/farms/${farm}/power-outages/summary${december}`).expect(200);
    expect(total.body.data).toEqual({
      count: 2,
      durationMinutes: 120,
      generatorMinutes: 20,
      fuelLitres: '2.50',
      fuelCost: '250.50',
    });
    const bad = Buffer.from('["x","y"]').toString('base64url');
    await call(owner, 'get', `/farms/${farm}/power-outages?cursor=${bad}`).expect(400);
  });

  it.each([
    [{}, 'startAt', 'isIso8601'],
    [{ startAt: '2026-12-27T11:30:00' }, 'startAt', 'matches'],
    [{ startAt: at('2026-12-28T01:06') }, 'startAt', 'inFuture'],
    [{ startAt: at('2026-12-27T11:30'), endAt: at('2026-12-27T11:30') }, 'endAt', 'notAfterStart'],
    [{ ...CUT, generatorMinutes: -1 }, 'generatorMinutes', 'min'],
    [{ ...CUT, fuelLitres: '1.234' }, 'fuelLitres', 'isDecimalString'],
    [{ ...CUT, fuelCost: 440 }, 'fuelCost', 'isDecimalString'],
  ])('refuses %j', async (body, field, issue) => {
    const res = await post(worker, farmId, body).expect(400);
    expect(res.body.error.details).toContainEqual(expect.objectContaining({ field, issue }));
  });

  it('answers strangers and members of other farms 404, and readers 403 on writes', async () => {
    const [outage] = (await read(owner, farmId)).data as [Outage];
    const other = await newFarm();
    const hidden = await record(owner, other, CUT);
    await patch(worker, hidden, { generatorMinutes: 1 }).expect(404);
    await post(worker, other, CUT).expect(404);
    const routes: [Method, string, Body][] = [
      ['get', `/farms/${farmId}/power-outages`, {}],
      ['get', `/farms/${farmId}/power-outages/summary`, {}],
      ['post', `/farms/${farmId}/power-outages`, CUT],
      ['patch', `/power-outages/${outage.id}`, { version: 1 }],
    ];
    for (const [method, path, body] of routes) {
      const away = await call(stranger, method, path, stranger.tenantId).send(body);
      const reader = await call(accountant, method, path).send(body);
      expect([method, path, away.status, reader.status]).toEqual([
        method,
        path,
        404,
        method === 'get' ? 200 : 403,
      ]);
    }
  });
});
