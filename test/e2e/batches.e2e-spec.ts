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
 * B14 end to end on a real database with the seeded catalog (APIEndpoint §8; FR-BAT-01, -02, -05, -07,
 * -08, -10, BR-02, AC-11, AC-12, AC-13).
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
const BROILER_TEMPLATE = '0193d000-0003-7000-8000-000000000001';
const SHED = { name: 'শেড ১', type: 'SHED', capacity: 1200, area: { value: '1200', unit: 'SQFT' } };

describe('Batches (B14) over HTTP', () => {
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
  let farmId: string;
  let otherFarmId: string;
  let limitedUnit: string;

  const api = () => request(app.getHttpServer());
  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (who: Account, method: Method, path: string, tenantId = owner.tenantId): request.Test =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${who.token}`).set('X-Tenant-Id', tenantId);

  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801814${String(seq).padStart(6, '0')}`;
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.14.0.${seq}`)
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
  const closed = async (): Promise<Data> => {
    const batch = await newBatch();
    await call(owner, 'post', `/batches/${batch.id}/close`)
      .send({ culls: 10, lost: 990, reason: 'বন্যা' })
      .expect(200);
    return batch;
  };
  const unitStatus = async (id: string): Promise<unknown> =>
    (await call(owner, 'get', `/units/${id}`).expect(200)).body.data;
  const other = async (): Promise<string> =>
    (await admin.breed.findFirstOrThrow({ where: { speciesId: { not: BROILER } } })).id;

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
    stranger = await signUp();
    farmId = await newFarm();
    otherFarmId = await newFarm({ name: 'পদ্মা মৎস্য' });
    limitedUnit = await newUnit(farmId);
    await join(manager, 'MANAGER', [farmId]);
    await join(worker, 'WORKER', [farmId]);
    await join(accountant, 'ACCOUNTANT', [farmId]);
    await join(limited, 'MANAGER', [farmId], [limitedUnit]);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
  });

  describe('placing a batch (FR-BAT-01, -02, -10)', () => {
    it('copies the template, gives a code and makes the unit ACTIVE', async () => {
      const unitId = await newUnit(farmId);
      const batch = await newBatch(unitId, { name: 'শীতের ব্যাচ' });
      expect(batch).toMatchObject({
        name: 'শীতের ব্যাচ',
        status: 'ACTIVE',
        cultureMode: 'SINGLE_CYCLE',
        fundingType: 'CASH',
        ageDays: 18,
        stage: 'GROWING',
        population: 1000,
        initialAvgWeightKg: '0.042',
        unitCost: '40.00',
        extraCosts: [{ category: 'TRANSPORT', amount: '800.00' }],
        placementCost: '40800.00',
        templateVersion: 1,
        template: { templateId: BROILER_TEMPLATE, version: 1, status: 'DRAFT' },
        closedAt: null,
        version: 1,
      });
      expect(batch.code).toMatch(/^BR-2612-\d\d$/);
      expect(await unitStatus(unitId)).toMatchObject({ status: 'ACTIVE', lastCycleEnd: null });

      // A later template change does not reach the batch (INV-10).
      await admin.batchTemplateVersion.updateMany({
        where: { templateId: BROILER_TEMPLATE },
        data: { feedPhases: [] },
      });
      const again = await call(owner, 'get', `/batches/${batch.id}`).expect(200);
      expect(again.body.data.template).toEqual(batch['template']);
      expect(again.body.data.stage).toBe('GROWING');
      await seedCatalog(admin);
    });

    it('numbers batches one after another, also when they are placed together', async () => {
      const units = await Promise.all([1, 2, 3].map(() => newUnit(farmId)));
      const made = await Promise.all(units.map((u) => newBatch(u, { startDate: '2026-10-05' })));
      expect(made.map((b) => b.code).sort()).toEqual(['BR-2610-01', 'BR-2610-02', 'BR-2610-03']);
    });

    it('takes the same client id once', async () => {
      const id = uuid7();
      const unitId = await newUnit(farmId);
      const first = await newBatch(unitId, { id });
      expect(await newBatch(unitId, { id })).toEqual(first);
      const changed = await call(owner, 'post', '/batches').send(placed(unitId, { id, initialQty: 999 }));
      expect([changed.status, changed.body.error.code]).toEqual([409, 'DUPLICATE_CLIENT_ID']);
    });

    it('refuses a second batch in the unit, also in parallel (FR-BAT-05)', async () => {
      const unitId = await newUnit(farmId);
      const results = await Promise.all(
        [1, 2].map(() => call(owner, 'post', '/batches').send(placed(unitId))),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const refused = results.find((r) => r.status === 409);
      const made = results.find((r) => r.status === 201);
      expect(refused?.body.error).toMatchObject({
        code: 'UNIT_OCCUPIED',
        details: [{ field: 'unitId', issue: 'occupied', batchIds: [made?.body.data.id] }],
      });
    });

    it('takes several in a unit that allows it, which stays ACTIVE until the last one closes', async () => {
      const unitId = await newUnit(farmId, { allowMultipleActiveBatches: true });
      const [a, b] = [await newBatch(unitId), await newBatch(unitId)];
      const all = { lost: 1000, reason: 'বন্যা' };
      await call(owner, 'post', `/batches/${a.id}/close`).send(all).expect(200);
      expect(await unitStatus(unitId)).toMatchObject({ status: 'ACTIVE' });
      await call(owner, 'post', `/batches/${b.id}/close`).send(all).expect(200);
      expect(await unitStatus(unitId)).toMatchObject({ status: 'CLEANING', lastCycleEnd: '2026-12-28' });
    });

    it.each([
      [{ startDate: '2026-12-29' }, 'startDate', 'inFuture'],
      [{ startDate: '2026-02-30' }, 'startDate', 'isLocalDate'],
      [{ initialQty: 0 }, 'initialQty', 'min'],
      [{ unitCost: '-1' }, 'unitCost', 'isDecimalString'],
      [{ speciesId: '0193d000-0001-7000-8000-0000000000ff' }, 'speciesId', 'notFound'],
      [{ templateId: '0193d000-0003-7000-8000-0000000000ff' }, 'templateId', 'notForBreed'],
      [{ fundingType: 'CONTRACT' }, 'fundingType', 'isIn'],
      [{ fundingType: 'DEALER_CREDIT' }, 'dealerLinkId', 'required'],
      [{ fundingType: 'DEALER_CREDIT', dealerLinkId: uuid7() }, 'dealerLinkId', 'notFound'],
      [{ cultureMode: 'ROLLING' }, 'cultureMode', 'isIn'],
      [{ extraCosts: [{ category: 'X', amount: '1' }] }, 'extraCosts.0.category', 'isIn'],
      [{ dealerLinkId: uuid7() }, 'dealerLinkId', 'onlyForDealerCredit'],
    ])('refuses %j', async (body, field, issue) => {
      const res = await call(owner, 'post', '/batches').send(placed(limitedUnit, body)).expect(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field, issue })]);
    });

    it('refuses a breed of another species and a unit that is not ready', async () => {
      const unitId = await newUnit(farmId);
      const breed = await call(owner, 'post', '/batches').send(placed(unitId, { breedId: await other() }));
      expect(breed.body.error.details).toEqual([{ field: 'breedId', issue: 'notOfSpecies' }]);
      await call(owner, 'post', `/units/${unitId}/status`).send({ status: 'CLEANING' }).expect(200);
      const busy = await call(owner, 'post', '/batches').send(placed(unitId)).expect(400);
      expect(busy.body.error.details).toEqual([
        { field: 'unitId', issue: 'unitNotReady', status: 'CLEANING' },
      ]);
      // Nothing of the refused batch stays.
      const list = await call(owner, 'get', `/batches?farmId=${farmId}&limit=200`).expect(200);
      expect((list.body.data as Data[]).filter((b) => b['unitId'] === unitId)).toEqual([]);
    });
  });

  describe('who may do what (FR-USR-02, AC-11, AC-12)', () => {
    it('hides money from members without finance.view, on every read', async () => {
      const { id } = await newBatch();
      const money = ['unitCost', 'extraCosts', 'placementCost', 'finance'];
      const seen = async (who: Account): Promise<string[]> => {
        const bodies = [
          (await call(who, 'get', `/batches/${id}`).expect(200)).body.data,
          (await call(who, 'get', `/batches/${id}/kpis`).expect(200)).body.data,
          ...(await call(who, 'get', `/batches?farmId=${farmId}`).expect(200)).body.data,
        ] as object[];
        return money.filter((key) => bodies.some((b) => key in b));
      };
      expect(await seen(owner)).toEqual(money);
      expect(await seen(accountant)).toEqual(money);
      expect(await seen(worker)).toEqual([]);
      expect(await seen(manager)).toEqual([]);
      const made = await call(manager, 'post', '/batches')
        .send(placed(await newUnit(farmId)))
        .expect(201);
      expect(money.filter((key) => key in (made.body.data as object))).toEqual([]);
    });

    it('answers another tenant 404 on every route', async () => {
      const { id } = await closed();
      const routes: [Method, string, Record<string, unknown>][] = [
        ['get', `/batches/${id}`, {}],
        ['get', `/batches/${id}/kpis`, {}],
        ['patch', `/batches/${id}`, { version: 1, name: 'x' }],
        ['post', `/batches/${id}/close`, {}],
        ['post', `/batches/${id}/adjustments`, { feedKg: '1', reason: 'x' }],
        ['get', `/batches?farmId=${farmId}`, {}],
        ['post', '/batches', placed(await newUnit(farmId))],
      ];
      for (const [method, path, body] of routes) {
        // An OWNER of another tenant "sees every farm" of their own tenant only.
        const res = await call(stranger, method, path, stranger.tenantId).send(body);
        const expected = method === 'get' && path.includes('?') ? 200 : 404;
        expect([method, path, res.status]).toEqual([method, path, expected]);
        if (expected === 200) expect(res.body.data).toEqual([]);
      }
    });

    it('keeps members to their farms and units', async () => {
      const mine = await newBatch(limitedUnit);
      const notMine = await newBatch();
      const elsewhere = await newBatch(await newUnit(otherFarmId), { farmId: otherFarmId });
      const list = await call(limited, 'get', '/batches').expect(200);
      expect((list.body.data as Data[]).map((b) => b.id)).toEqual([mine.id]);
      await call(limited, 'get', `/batches/${mine.id}`).expect(200);
      expect((await call(limited, 'get', `/batches/${notMine.id}`).expect(403)).body.error.code).toBe(
        'FORBIDDEN_FARM',
      );
      await call(limited, 'get', `/batches/${elsewhere.id}`).expect(404);
      await call(limited, 'get', `/batches?farmId=${otherFarmId}`).expect(404);
      await call(limited, 'post', '/batches')
        .send(placed(await newUnit(farmId)))
        .expect(403);
      const away = placed(await newUnit(otherFarmId), { farmId: otherFarmId });
      await call(manager, 'post', '/batches').send(away).expect(404);
      // A unit of one farm under another farm's id.
      await call(owner, 'post', '/batches')
        .send({ ...away, farmId })
        .expect(404);
    });

    it('lets workers read only, and managers do all but the corrections of an owner', async () => {
      const { id, version } = await newBatch();
      await call(worker, 'post', '/batches')
        .send(placed(await newUnit(farmId)))
        .expect(403);
      await call(worker, 'patch', `/batches/${id}`).send({ version, name: 'x' }).expect(403);
      await call(worker, 'post', `/batches/${id}/close`).send({}).expect(403);
      const qty = await call(manager, 'patch', `/batches/${id}`).send({
        version,
        initialQty: 9,
        reason: 'x',
      });
      expect([qty.status, qty.body.error.code]).toEqual([403, 'FORBIDDEN_ROLE']);
      await call(manager, 'post', `/batches/${id}/close`).send({ lost: 1000, reason: 'বন্যা' }).expect(200);
      await call(manager, 'post', `/batches/${id}/adjustments`)
        .send({ feedKg: '1', reason: 'x' })
        .expect(403);
    });
  });

  describe('list and edit (M-31, M-34)', () => {
    it('filters and pages', async () => {
      const farm = await newFarm();
      const ids: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        ids.push((await newBatch(await newUnit(farm), { farmId: farm })).id);
      }
      await call(owner, 'post', `/batches/${ids[0]}/close`).send({ lost: 1000, reason: 'x' }).expect(200);
      const list = async (query: string) =>
        (await call(owner, 'get', `/batches?farmId=${farm}${query}`).expect(200)).body as {
          data: Data[];
          meta: { nextCursor: string | null };
        };
      const idsOf = (body: { data: Data[] }): string[] => body.data.map((b) => b.id);
      expect(idsOf(await list('&status=ACTIVE'))).toHaveLength(2);
      expect(idsOf(await list('&status=CLOSED'))).toEqual([ids[0]]);
      expect(idsOf(await list(`&species=${BROILER}`))).toHaveLength(3);
      expect(idsOf(await list(`&species=${uuid7()}`))).toEqual([]);
      const first = await list('&limit=2');
      const rest = await list(`&limit=2&cursor=${first.meta.nextCursor}`);
      expect([...idsOf(first), ...idsOf(rest)].sort()).toEqual([...ids].sort());
      expect(rest.meta.nextCursor).toBeNull();
      expect(first.data[0]).not.toHaveProperty('template');
      await call(owner, 'get', '/batches?status=x').expect(400);
    });

    it('edits details with the right version only', async () => {
      const { id, version } = await newBatch();
      const edited = await call(manager, 'patch', `/batches/${id}`)
        .set('If-Match', String(version))
        .send({ name: 'নতুন', notes: 'ভালো বাচ্চা' })
        .expect(200);
      expect(edited.body.data).toMatchObject({ name: 'নতুন', notes: 'ভালো বাচ্চা', version: version + 1 });
      const stale = await call(owner, 'patch', `/batches/${id}`).send({ version, name: 'x' }).expect(409);
      expect(stale.body.error.code).toBe('VERSION_CONFLICT');
      const breed = await call(owner, 'patch', `/batches/${id}`)
        .send({ version: version + 1, breedId: await other() })
        .expect(400);
      expect(breed.body.error.details).toEqual([{ field: 'breedId', issue: 'notOfSpecies' }]);
    });

    it('corrects the placement for an owner with a reason, and keeps the old values', async () => {
      const { id, version } = await newBatch();
      const body = { version, initialQty: 980, startDate: '2026-12-12' };
      const bare = await call(owner, 'patch', `/batches/${id}`).send(body).expect(400);
      expect(bare.body.error.details).toEqual([{ field: 'reason', issue: 'required' }]);
      await call(owner, 'patch', `/batches/${id}`)
        .send({ ...body, startDate: '2027-01-01', reason: 'x' })
        .expect(400);
      const res = await call(owner, 'patch', `/batches/${id}`)
        .send({ ...body, reason: 'আবার গণনা' })
        .expect(200);
      expect(res.body.data).toMatchObject({ population: 980, ageDays: 16, placementCost: '40000.00' });
      const log = await admin.batchAdjustment.findMany({ where: { batchId: id } });
      expect(log).toEqual([
        expect.objectContaining({
          kind: 'PLACEMENT',
          reason: 'আবার গণনা',
          createdBy: owner.userId,
          changes: {
            initialQty: { from: 1000, to: 980 },
            startDate: { from: '2026-12-10', to: '2026-12-12' },
          },
        }),
      ]);
    });
  });

  it('gives the figures of a running batch and leaves unknown ones null (FR-BAT-08)', async () => {
    const { id } = await newBatch();
    const res = await call(owner, 'get', `/batches/${id}/kpis`).expect(200);
    expect(res.body.data).toEqual({
      asOf: '2026-12-28',
      ageDays: 18,
      stage: 'GROWING',
      population: 1000,
      cumMortality: 0,
      cumCulls: 0,
      lostUnits: 0,
      soldUnits: 0,
      mortalityPct: '0.00',
      livabilityPct: '100.00',
      cumFeedKg: '0.000',
      latestAvgWeightKg: null,
      latestSampleDate: null,
      targetAvgWeightKg: '0.749',
      fcr: null,
      fcrTarget: '1.16',
      epef: null,
      dailyGainG: null,
      sgr: null,
      biomassKg: null,
      feedDaysRemaining: null,
      withdrawalBlockedUntil: null,
      finance: {
        costToDate: '40800.00',
        feedCost: '0.00',
        healthCost: '0.00',
        revenue: '0.00',
        expenseCost: '0.00',
        overheadCost: '0.00',
        salesDue: '0.00',
        projectedProfit: null,
        breakEvenPricePerKg: null,
      },
    });
  });

  describe('closing (FR-BAT-07, BR-02) and correcting a closed batch (AC-13)', () => {
    it('closes only when every bird is accounted for, then is read-only', async () => {
      const unitId = await newUnit(farmId);
      const { id, version } = await newBatch(unitId);
      const close = (body: Record<string, unknown>) => call(owner, 'post', `/batches/${id}/close`).send(body);
      const early = await close({}).expect(422);
      expect(early.body.error).toMatchObject({
        code: 'BATCH_HAS_POPULATION',
        details: [{ field: 'population', remaining: 1000 }],
      });
      expect((await close({ lost: 1001, reason: 'x' }).expect(422)).body.error.code).toBe(
        'POPULATION_EXCEEDED',
      );
      const bare = await close({ lost: 1000 }).expect(400);
      expect(bare.body.error.details).toEqual([{ field: 'reason', issue: 'required' }]);
      expect(await unitStatus(unitId)).toMatchObject({ status: 'ACTIVE' });

      const done = await close({ culls: 10, lost: 990, reason: 'বন্যা' }).expect(200);
      expect(done.body.data).toMatchObject({ status: 'CLOSED', population: 0, ageDays: 18 });
      expect(done.body.data.closeGraceUntil).toBe(done.body.data.closedAt);
      expect(await unitStatus(unitId)).toMatchObject({ status: 'CLEANING', lastCycleEnd: '2026-12-28' });
      const kpis = await call(owner, 'get', `/batches/${id}/kpis`).expect(200);
      expect(kpis.body.data).toMatchObject({ cumCulls: 10, lostUnits: 990, mortalityPct: '1.00' });

      for (const res of [
        await close({}),
        await call(owner, 'patch', `/batches/${id}`).send({ version: version + 1, name: 'x' }),
      ]) {
        expect([res.status, res.body.error.code]).toEqual([410, 'BATCH_CLOSED']);
      }
    });

    it('uses the grace period of the tenant', async () => {
      await admin.$executeRaw`
        UPDATE tenant SET settings = settings || '{"closeGraceDays": 3}' WHERE id = ${owner.tenantId}::uuid`;
      const { id } = await closed();
      const res = await call(owner, 'get', `/batches/${id}`).expect(200);
      expect(res.body.data.closeGraceUntil).toBe('2026-12-30T19:00:00.000Z');
      await admin.$executeRaw`
        UPDATE tenant SET settings = settings - 'closeGraceDays' WHERE id = ${owner.tenantId}::uuid`;
    });

    it('takes explained corrections that keep the batch empty, once per client id', async () => {
      const { id } = await closed();
      const adjust = (body: Record<string, unknown>) =>
        call(owner, 'post', `/batches/${id}/adjustments`).send(body);
      const change = { id: uuid7(), mortality: 2, lost: -2, feedKg: '50.5', reason: 'ভুল লেখা' };
      const res = await adjust(change).expect(201);
      expect(res.body.data).toMatchObject({
        id: change.id,
        batchId: id,
        mortality: 2,
        culls: 0,
        lost: -2,
        feedKg: '50.500',
        reason: 'ভুল লেখা',
        createdBy: owner.userId,
      });
      expect((await adjust(change).expect(201)).body.data).toEqual(res.body.data);
      expect((await adjust({ ...change, feedKg: '51' }).expect(409)).body.error.code).toBe(
        'DUPLICATE_CLIENT_ID',
      );
      const kpis = await call(owner, 'get', `/batches/${id}/kpis`).expect(200);
      expect(kpis.body.data).toMatchObject({
        population: 0,
        cumMortality: 2,
        lostUnits: 988,
        cumFeedKg: '50.500',
      });

      await adjust({ feedKg: '1' }).expect(400);
      await adjust({ reason: 'x' }).expect(400);
      await adjust({ culls: -11, lost: 11, reason: 'x' }).expect(400);
      expect((await adjust({ lost: -1, reason: 'x' }).expect(422)).body.error.code).toBe(
        'BATCH_HAS_POPULATION',
      );
      expect((await adjust({ lost: 1, reason: 'x' }).expect(422)).body.error.code).toBe(
        'POPULATION_EXCEEDED',
      );
      const stored = await admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } });
      expect([stored.population, stored.cumMortality, stored.lostUnits]).toEqual([0, 2, 988]);
    });

    it('refuses a correction on a running batch', async () => {
      const { id } = await newBatch();
      const res = await call(owner, 'post', `/batches/${id}/adjustments`)
        .send({ feedKg: '1', reason: 'x' })
        .expect(400);
      expect(res.body.error.details).toEqual([{ field: 'batchId', issue: 'notClosed' }]);
    });
  });

  it('keeps a farm with a running batch, and its unit ACTIVE', async () => {
    const farm = await newFarm();
    const unitId = await newUnit(farm);
    const { id } = await newBatch(unitId, { farmId: farm });
    await call(owner, 'post', `/units/${unitId}/status`).send({ status: 'EMPTY' }).expect(400);
    await call(owner, 'delete', `/farms/${farm}`).expect(400);
    await call(owner, 'post', `/batches/${id}/close`).send({ lost: 1000, reason: 'x' }).expect(200);
    await call(owner, 'delete', `/farms/${farm}`).expect(204);
  });
});
