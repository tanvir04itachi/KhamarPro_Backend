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
 * B15 end to end on a real database with the seeded catalog (APIEndpoint §9; FR-DLY-01..04, -07..10,
 * FR-SYN-05, BR-01, BR-05, AC-04, AC-05, AC-13).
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

describe('Daily records (B15) over HTTP', () => {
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
  /** A batch for requests that are refused. */
  let refusing: string;

  const api = () => request(app.getHttpServer());
  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (who: Account, method: Method, path: string, tenantId = owner.tenantId): request.Test =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${who.token}`).set('X-Tenant-Id', tenantId);

  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801815${String(seq).padStart(6, '0')}`;
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.15.0.${seq}`)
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
  /** Today in Dhaka is 2026-12-28. */
  const TODAY = '2026-12-28';
  type Body = Record<string, unknown>;
  const post = (who: Account, batchId: string, body: Body = {}): request.Test =>
    call(who, 'post', `/batches/${batchId}/daily-records`).send({ recordDate: TODAY, ...body });
  const record = async (who: Account, batchId: string, body: Body = {}): Promise<Entry> =>
    (await post(who, batchId, body).expect(201)).body.data as Entry;
  type Entry = Body & { id: string; version: number };
  const patch = (who: Account, entry: Entry, body: Body): request.Test =>
    call(who, 'patch', `/daily-records/${entry.id}`).send({ version: entry.version, ...body });
  const kpis = async (batchId: string): Promise<Body> =>
    (await call(owner, 'get', `/batches/${batchId}/kpis`).expect(200)).body.data as Body;
  const dayOf = async (batchId: string, date = TODAY): Promise<Body & { entries: Entry[] }> =>
    (await call(owner, 'get', `/batches/${batchId}/daily-records?from=${date}&to=${date}`).expect(200)).body
      .data[0] as Body & { entries: Entry[] };
  const setting = (json: string): Promise<number> =>
    admin.$executeRawUnsafe(
      'UPDATE tenant SET settings = settings || $2::jsonb WHERE id = $1::uuid',
      owner.tenantId,
      json,
    );
  const CAUSES = ['0193d000-0006-7000-8000-000000000001', '0193d000-0006-7000-8000-000000000002'];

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
    refusing = (await newBatch()).id;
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

  describe('recording a day (FR-DLY-01..03, M-40)', () => {
    it('stores the entry, converts bags and updates the batch', async () => {
      const { id } = await newBatch();
      const res = await post(worker, id, {
        mortality: 3,
        culls: 1,
        mortalityDetails: [{ causeId: CAUSES[0], count: 2 }],
        feed: [
          { feedName: 'স্টার্টার', qty: '2.5', qtyUnit: 'BAG', kgPerUnit: '25' },
          { qty: '500', qtyUnit: 'G' },
        ],
        waterL: '180',
        tempC: '33.0',
        humidityPct: '78',
        tasksDone: ['LITTER_TURNING'],
        notes: '',
        source: 'WORKER_APP',
      }).expect(201);
      expect(res.body).not.toHaveProperty('warnings');
      expect(res.body.data).toMatchObject({
        batchId: id,
        recordDate: TODAY,
        mortality: 3,
        culls: 1,
        mortalityDetails: [{ causeId: CAUSES[0], count: 2 }],
        feedKg: '63.000',
        waterL: '180.000',
        tempC: '33.00',
        humidityPct: '78.00',
        tasksDone: ['LITTER_TURNING'],
        notes: null,
        source: 'WORKER_APP',
        enteredBy: { id: worker.userId },
        isLate: false,
        lateApprovalStatus: null,
        populationAfter: 996,
        conflictFlag: false,
        version: 1,
      });
      expect(await kpis(id)).toMatchObject({
        population: 996,
        cumMortality: 3,
        cumCulls: 1,
        mortalityPct: '0.40',
        cumFeedKg: '63.000',
      });
      const stored = await admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } });
      expect(stored.population).toBe(996);
    });

    it('adds up entries of two workers and flags the day (AC-04)', async () => {
      const { id } = await newBatch();
      await record(worker, id, { mortality: 3, tempC: '33', feed: [{ qty: '20', qtyUnit: 'KG' }] });
      const res = await post(second, id, { mortality: 2, tempC: '31', feed: [{ qty: '5', qtyUnit: 'KG' }] })
        .set('Accept-Language', 'en')
        .expect(201);
      expect(res.body.data).toMatchObject({ populationAfter: 995, conflictFlag: true });
      expect((res.body.warnings as { code: string }[]).map((w) => w.code)).toEqual(['CONFLICT_FLAGGED']);
      const day = await dayOf(id);
      expect(day).toMatchObject({
        mortality: 5,
        feedKg: '25.000',
        tempC: '31.00',
        entryCount: 2,
        conflictFlag: true,
      });
      expect(day.entries.map((e) => e['mortality'])).toEqual([3, 2]);
    });

    it('never lets deaths exceed the living birds, also in parallel (BR-01, AC-05)', async () => {
      const { id } = await newBatch(undefined, { initialQty: 20 });
      const over = await post(worker, id, { mortality: 15, culls: 6 }).expect(422);
      expect(over.body.error).toMatchObject({
        code: 'POPULATION_EXCEEDED',
        details: [{ field: 'population', exceededBy: 1 }],
      });
      const both = await Promise.all([worker, second].map((w) => post(w, id, { mortality: 15 })));
      expect(both.map((r) => r.status).sort()).toEqual([201, 422]);
      expect(await kpis(id)).toMatchObject({ population: 5 });
      expect((await dayOf(id)).entries).toHaveLength(1);
    });

    it('stores a repeated client id once, also in parallel (FR-SYN-03)', async () => {
      const { id } = await newBatch();
      const body = { id: uuid7(), mortality: 4, mortalityDetails: [{ causeId: CAUSES[1], count: 4 }] };
      const sent = await Promise.all([1, 2, 3].map(() => post(worker, id, body)));
      expect(sent.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(sent.map((r) => JSON.stringify(r.body.data))).size).toBe(1);
      expect(await kpis(id)).toMatchObject({ cumMortality: 4 });
      const other = await post(worker, id, { ...body, mortality: 5 }).expect(409);
      expect(other.body.error.code).toBe('DUPLICATE_CLIENT_ID');
    });

    it.each([
      [{ recordDate: '2026-12-29' }, 'recordDate', 'tooLate'],
      [{ recordDate: '2026-12-09' }, 'recordDate', 'beforePlacement'],
      [{ mortality: -1 }, 'mortality', 'min'],
      [{ mortality: 1.5 }, 'mortality', 'isInt'],
      [{ tempC: '61' }, 'tempC', 'isDecimalString'],
      [{ humidityPct: '101' }, 'humidityPct', 'isDecimalString'],
      [{ feed: [{ qty: '1', qtyUnit: 'BAG' }] }, 'feed.kgPerUnit', 'required'],
      [{ feed: [{ qty: '0', qtyUnit: 'KG' }] }, 'feed.0.qty', 'isDecimalString'],
      [{ feed: [{ qty: '1', qtyUnit: 'KG', itemId: uuid7() }] }, 'feed.0.itemId', 'noFeed'],
      [{ feed: [{ qty: '1', qtyUnit: 'KG', lotId: uuid7() }] }, 'feed.0.lotId', 'whitelistValidation'],
      [{ negativeStockOverride: { reason: ' ' } }, 'negativeStockOverride.reason', 'matches'],
      [{ mortalityDetails: [{ causeId: CAUSES[0], count: 1 }] }, 'mortalityDetails', 'moreThanMortality'],
      [
        { mortality: 1, mortalityDetails: [{ causeId: '0193d000-0006-7000-8000-0000000000ff', count: 1 }] },
        'causeId',
        'notFound',
      ],
      [{ source: 'AGENT' }, 'source', 'isIn'],
      [{ clientCreatedAt: '2026-12-28' }, 'clientCreatedAt', 'matches'],
    ])('refuses %j', async (body, field, issue) => {
      const res = await post(worker, refusing, body).expect(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field, issue })]);
    });
  });

  it('pre-fills yesterday and the target for the age (FR-DLY-04)', async () => {
    const { id } = await newBatch();
    const get = async (query = ''): Promise<Body> =>
      (await call(worker, 'get', `/batches/${id}/daily-records/prefill${query}`).expect(200)).body
        .data as Body;
    expect(await get()).toMatchObject({ yesterday: null, entryCount: 0, population: 1000 });
    await record(worker, id, {
      recordDate: '2026-12-27',
      mortality: 100,
      feed: [{ qty: '2.5', qtyUnit: 'BAG', kgPerUnit: '25' }],
      tempC: '30',
    });
    await record(worker, id, {});
    expect(await get()).toEqual({
      recordDate: TODAY,
      ageDays: 18,
      population: 900,
      entryCount: 1,
      isLate: false,
      needsApproval: false,
      yesterday: {
        mortality: 100,
        culls: 0,
        feed: [
          { itemId: null, feedName: null, qty: '2.500', qtyUnit: 'BAG', kgPerUnit: '25.000', kg: '62.500' },
        ],
        feedKg: '62.500',
        waterL: null,
        tempC: '30.00',
        humidityPct: null,
      },
      target: { feedGPerUnit: '100.714', feedKg: '90.643', avgWeightKg: '0.749' },
    });
    expect(await get('?date=2026-12-24')).toMatchObject({ isLate: true, needsApproval: true, ageDays: 14 });
    await call(worker, 'get', `/batches/${id}/daily-records/prefill?date=2026-12-29`).expect(400);
  });

  describe('late entries (FR-DLY-07, BR-05; M-45, W-22)', () => {
    type Approval = Body & { id: string; entry: Entry };
    const queue = async (who: Account, query = ''): Promise<Approval[]> =>
      (await call(who, 'get', `/approvals/late-entries?limit=200${query}`).expect(200)).body
        .data as Approval[];
    const pendingOf = async (entry: Entry): Promise<Approval> => {
      const found = (await queue(manager)).find((a) => a.entry.id === entry.id);
      if (!found) throw new Error('not in the queue');
      return found;
    };
    const LATE = { recordDate: '2026-12-24', mortality: 2, lateReason: 'কর্মী ছুটিতে ছিলেন' };

    it('flags an entry inside the window and counts it', async () => {
      const { id } = await newBatch();
      const entry = await record(worker, id, { recordDate: '2026-12-25', mortality: 1 });
      expect(entry).toMatchObject({ isLate: true, lateApprovalStatus: null, populationAfter: 999 });
    });

    it('waits for a manager beyond the window, and counts only once approved', async () => {
      const { id } = await newBatch();
      const bare = await post(worker, id, { ...LATE, lateReason: undefined }).expect(422);
      expect(bare.body.error).toMatchObject({
        code: 'BACKDATE_WINDOW_EXCEEDED',
        details: [{ field: 'lateReason', issue: 'required', windowDays: 3 }],
      });
      const res = await post(worker, id, LATE).expect(201);
      expect(res.body.data).toMatchObject({ lateApprovalStatus: 'PENDING', populationAfter: 1000 });
      expect((res.body.warnings as { code: string }[]).map((w) => w.code)).toEqual(['LATE_ENTRY']);
      expect(await dayOf(id, LATE.recordDate)).toMatchObject({ mortality: 0, entryCount: 0 });

      const waiting = await pendingOf(res.body.data as Entry);
      expect(waiting).toMatchObject({
        status: 'PENDING',
        requestedBy: { id: worker.userId },
        decidedBy: null,
        entry: { mortality: 2, lateReason: LATE.lateReason },
      });
      const decide = (what: string, body: Body = {}) =>
        call(manager, 'post', `/approvals/late-entries/${waiting.id}/${what}`).send(body);
      for (let i = 0; i < 2; i += 1) {
        const done = await decide('approve', { note: 'ঠিক আছে' }).expect(200);
        expect(done.body.data).toMatchObject({ status: 'APPROVED', decidedBy: { id: manager.userId } });
      }
      expect(await kpis(id)).toMatchObject({ population: 998, cumMortality: 2 });
      expect(await dayOf(id, LATE.recordDate)).toMatchObject({ mortality: 2, entryCount: 1 });
      const again = await decide('reject', { note: 'না' }).expect(400);
      expect(again.body.error.details).toMatchObject([{ issue: 'alreadyDecided', status: 'APPROVED' }]);
    });

    it('keeps a rejected entry visible, without counting or changing it', async () => {
      const { id } = await newBatch();
      const entry = await record(worker, id, LATE);
      const { id: approval } = await pendingOf(entry);
      const reject = (body: Body) =>
        call(manager, 'post', `/approvals/late-entries/${approval}/reject`).send(body);
      await reject({}).expect(400);
      await reject({ note: 'ভুল তারিখ' }).expect(200);
      expect(await kpis(id)).toMatchObject({ population: 1000 });
      const day = await dayOf(id, LATE.recordDate);
      expect(day.entries).toMatchObject([{ lateApprovalStatus: 'REJECTED' }]);
      const now = day.entries[0] as Entry;
      const edit = await patch(owner, now, { mortality: 1, reason: 'x' }).expect(400);
      expect(edit.body.error.details).toEqual([{ field: 'id', issue: 'rejected' }]);
    });

    it('checks the population again when approving', async () => {
      const { id } = await newBatch(undefined, { initialQty: 10 });
      const entry = await record(worker, id, { ...LATE, mortality: 8 });
      await post(worker, id, { ...LATE, mortality: 11 }).expect(422);
      await record(worker, id, { mortality: 5 });
      const { id: approval } = await pendingOf(entry);
      const res = await call(manager, 'post', `/approvals/late-entries/${approval}/approve`).send({});
      expect([res.status, res.body.error.code]).toEqual([422, 'POPULATION_EXCEEDED']);
      expect((await pendingOf(entry)).status).toBe('PENDING');
    });

    it('does not make a manager wait for themselves, but keeps the reason', async () => {
      const { id } = await newBatch();
      await post(manager, id, { ...LATE, lateReason: undefined }).expect(422);
      const entry = await record(manager, id, LATE);
      expect(entry).toMatchObject({ lateApprovalStatus: 'APPROVED', populationAfter: 998 });
      const approved = (await queue(owner, '&status=APPROVED')).find((a) => a.entry.id === entry.id);
      expect(approved).toMatchObject({ decidedBy: { id: manager.userId } });
    });

    it('uses the time on the device for entries written offline, within reason', async () => {
      const { id } = await newBatch();
      const offline = { ...LATE, lateReason: undefined, clientCreatedAt: '2026-12-24T12:00:00Z' };
      expect(await record(worker, id, offline)).toMatchObject({ isLate: false, lateApprovalStatus: null });
      const tooOld = { ...offline, recordDate: '2026-12-11', clientCreatedAt: '2026-12-11T12:00:00Z' };
      expect((await post(worker, id, tooOld).expect(422)).body.error.code).toBe('BACKDATE_WINDOW_EXCEEDED');
    });

    it('uses the window of the tenant', async () => {
      const { id } = await newBatch();
      await setting('{"backdateWindowDays": 5}');
      try {
        expect(await record(worker, id, { recordDate: '2026-12-23' })).toMatchObject({
          isLate: true,
          lateApprovalStatus: null,
        });
      } finally {
        await setting('{"backdateWindowDays": 3}');
      }
    });

    it('shows the queue to owners and managers, for their farms and units only', async () => {
      await call(worker, 'get', '/approvals/late-entries').expect(403);
      const { id } = await newBatch();
      const { id: approval } = await pendingOf(await record(worker, id, LATE));
      expect((await queue(limited)).map((a) => a.id)).not.toContain(approval);
      const approve = (who: Account, tenantId = owner.tenantId) =>
        call(who, 'post', `/approvals/late-entries/${approval}/approve`, tenantId).send({});
      await approve(worker).expect(403);
      expect((await approve(limited).expect(403)).body.error.code).toBe('FORBIDDEN_FARM');
      await approve(stranger, stranger.tenantId).expect(404);
    });
  });

  describe('corrections (M-44, DomainModel §8.1)', () => {
    it('lets a worker correct their own entry of today only', async () => {
      const { id } = await newBatch();
      const mine = await record(worker, id, { mortality: 3, feed: [{ qty: '10', qtyUnit: 'KG' }] });
      const res = await patch(worker, mine, { mortality: 2 }).expect(200);
      expect(res.body.data).toMatchObject({ mortality: 2, feedKg: '10.000', populationAfter: 998 });
      expect(res.body.data.version).toBeGreaterThan(mine.version);
      await patch(worker, mine, { mortality: 1 }).expect(409);

      const theirs = await record(second, id, { mortality: 1 });
      const notOwn = await patch(worker, theirs, { mortality: 0 }).expect(403);
      expect(notOwn.body.error.details).toEqual([{ field: 'id', issue: 'notOwnEntry' }]);
      const past = await record(worker, id, { recordDate: '2026-12-27', mortality: 1 });
      const late = await patch(worker, past, { mortality: 0, reason: 'x' }).expect(403);
      expect(late.body.error.details).toEqual([{ field: 'id', issue: 'pastDay' }]);
    });

    it('wants a reason for a past day and keeps the values before and after', async () => {
      const { id } = await newBatch();
      const causes = [{ causeId: CAUSES[0], count: 3 }];
      const entry = await record(worker, id, {
        recordDate: '2026-12-27',
        mortality: 3,
        mortalityDetails: causes,
      });
      const bare = await patch(manager, entry, { mortality: 2 }).expect(400);
      expect(bare.body.error.details).toEqual([{ field: 'reason', issue: 'required' }]);
      const tooFew = await patch(manager, entry, { mortality: 2, reason: 'x' }).expect(400);
      expect(tooFew.body.error.details).toMatchObject([{ issue: 'moreThanMortality' }]);
      const fixed = [{ causeId: CAUSES[1], count: 2 }];
      await patch(manager, entry, { mortality: 2, mortalityDetails: fixed, reason: 'ভুল সংখ্যা' }).expect(200);
      expect(await kpis(id)).toMatchObject({ population: 998 });
      const detail = await call(worker, 'get', `/daily-records/${entry.id}`).expect(200);
      expect(detail.body.data).toMatchObject({
        mortality: 2,
        mortalityDetails: fixed,
        revisions: [
          {
            changes: {
              mortality: { from: 3, to: 2 },
              mortalityDetails: { from: causes, to: fixed },
            },
            reason: 'ভুল সংখ্যা',
            changedBy: { id: manager.userId },
          },
        ],
      });
      // The rows themselves are only added to.
      expect(await admin.mortalityDetail.count({ where: { entryId: entry.id } })).toBe(3);
    });

    it('changes nothing for the same values and never exceeds the population', async () => {
      const { id } = await newBatch(undefined, { initialQty: 10 });
      const entry = await record(worker, id, { mortality: 3 });
      const same = await patch(worker, entry, { mortality: 3 }).expect(200);
      expect(same.body.data.version).toBe(entry.version);
      const over = await patch(worker, entry, { mortality: 11 }).expect(422);
      expect(over.body.error.code).toBe('POPULATION_EXCEEDED');
      expect(await kpis(id)).toMatchObject({ population: 7 });
    });

    it('adds a cause later, once per client id and never beyond the deaths (M-42)', async () => {
      const { id } = await newBatch();
      const entry = await record(worker, id, { mortality: 3 });
      const add = (body: Body) =>
        call(worker, 'post', `/daily-records/${entry.id}/mortality-details`).send(body);
      const body = { id: uuid7(), causeId: CAUSES[0], count: 2 };
      for (let i = 0; i < 2; i += 1) {
        const res = await add(body).expect(201);
        expect(res.body.data.mortalityDetails).toEqual([{ causeId: CAUSES[0], count: 2, photos: [] }]);
      }
      await add({ ...body, count: 1 }).expect(409);
      await add({ causeId: CAUSES[1], count: 2 }).expect(400);
      await add({ causeId: CAUSES[1], count: 1 }).expect(201);
    });
  });

  describe('a closed batch (AC-13) and a moved start', () => {
    it('refuses entries, edits and approvals once locked', async () => {
      const { id } = await newBatch();
      const entry = await record(owner, id, { mortality: 10 });
      const pending = await record(worker, id, {
        recordDate: '2026-12-20',
        mortality: 1,
        lateReason: 'x',
      });
      const close = (lost: number) =>
        call(owner, 'post', `/batches/${id}/close`).send({ lost, reason: 'বন্যা' });
      await close(1000).expect(422);
      await close(990).expect(200);
      const approval = await admin.lateEntryApproval.findFirstOrThrow({ where: { entryId: pending.id } });
      const path = `/approvals/late-entries/${approval.id}`;
      for (const res of [
        await post(worker, id, { mortality: 0 }),
        await patch(owner, entry, { mortality: 9, reason: 'x' }),
        await call(owner, 'post', `${path}/approve`).send({}),
      ]) {
        expect([res.status, res.body.error.code]).toEqual([410, 'BATCH_CLOSED']);
      }
      await call(owner, 'post', `${path}/reject`).send({ note: 'ব্যাচ বন্ধ' }).expect(200);
      // Adjustments still work on top of the daily records.
      await call(owner, 'post', `/batches/${id}/adjustments`)
        .send({ mortality: -4, lost: 4, reason: 'x' })
        .expect(201);
      expect(await kpis(id)).toMatchObject({ population: 0, cumMortality: 6, lostUnits: 994 });
    });

    it('takes feed in the grace period, but no change that leaves birds over', async () => {
      const { id } = await newBatch();
      const entry = await record(owner, id, { mortality: 10 });
      await setting('{"closeGraceDays": 2}');
      try {
        await call(owner, 'post', `/batches/${id}/close`).send({ lost: 990, reason: 'x' }).expect(200);
        await record(worker, id, { feed: [{ qty: '5', qtyUnit: 'KG' }] });
        await post(worker, id, { mortality: 1 }).expect(422);
        const res = await patch(owner, entry, { mortality: 9 }).expect(422);
        expect(res.body.error.code).toBe('BATCH_HAS_POPULATION');
      } finally {
        await setting('{"closeGraceDays": 0}');
      }
    });

    it('does not let the placement move past the first record', async () => {
      const { id, version } = await newBatch();
      await record(worker, id, { recordDate: '2026-12-26' });
      const move = (startDate: string) =>
        call(owner, 'patch', `/batches/${id}`).send({ version, startDate, reason: 'x' });
      const res = await move('2026-12-27').expect(400);
      expect(res.body.error.details).toEqual([
        { field: 'startDate', issue: 'afterFirstRecord', firstRecord: '2026-12-26' },
      ]);
      await move('2026-12-26').expect(200);
    });
  });

  describe('list and access (W-21, FR-USR-02, AC-11)', () => {
    it('lists the days newest first, in pages and between dates', async () => {
      const { id } = await newBatch();
      for (const recordDate of ['2026-12-26', TODAY, '2026-12-27']) await record(worker, id, { recordDate });
      const list = async (query: string) => {
        const { body } = await call(accountant, 'get', `/batches/${id}/daily-records?${query}`).expect(200);
        const days = (body.data as { recordDate: string }[]).map((d) => d.recordDate);
        return { days, next: body.meta.nextCursor as string | null };
      };
      const first = await list('limit=2');
      expect(first.days).toEqual([TODAY, '2026-12-27']);
      expect(await list(`limit=2&cursor=${first.next}`)).toEqual({ days: ['2026-12-26'], next: null });
      expect((await list('from=2026-12-27&to=2026-12-27')).days).toEqual(['2026-12-27']);
      const bad = Buffer.from('["x","y"]').toString('base64url');
      await call(owner, 'get', `/batches/${id}/daily-records?cursor=${bad}`).expect(400);
    });

    it('answers strangers 404, other units 403, and readers 403 on writes', async () => {
      const { id } = await newBatch();
      const entry = await record(worker, id, { mortality: 1 });
      const detail = { causeId: CAUSES[0], count: 1 };
      const routes: [Method, string, Body][] = [
        ['get', `/batches/${id}/daily-records`, {}],
        ['get', `/batches/${id}/daily-records/prefill`, {}],
        ['post', `/batches/${id}/daily-records`, { recordDate: TODAY }],
        ['get', `/daily-records/${entry.id}`, {}],
        ['patch', `/daily-records/${entry.id}`, { version: 1, mortality: 0 }],
        ['post', `/daily-records/${entry.id}/mortality-details`, detail],
      ];
      for (const [method, path, body] of routes) {
        const away = await call(stranger, method, path, stranger.tenantId).send(body);
        const notMine = await call(limited, method, path).send(body);
        const reader = await call(accountant, method, path).send(body);
        expect([method, path, away.status, notMine.status, reader.status]).toEqual([
          method,
          path,
          404,
          403,
          method === 'get' ? 200 : 403,
        ]);
      }
    });
  });
});
