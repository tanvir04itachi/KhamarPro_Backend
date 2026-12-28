import { generateKeyPairSync } from 'node:crypto';

import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/**
 * B12 end to end on a real database (APIEndpoint §6; FR-FRM-01..05, -11, -12, FR-USR-02, AC-11): farms,
 * units, area normalisation, unit status, farm and unit scope, and invitations limited to units.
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
const SHED = { name: 'শেড ১', type: 'SHED', capacity: 1200, area: { value: '1200', unit: 'SQFT' } };

describe('Farms and units (B12) over HTTP', () => {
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
  let farmId: string;
  let otherFarmId: string;

  const api = () => request(app.getHttpServer());
  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (who: Account, method: Method, path: string, tenantId = owner.tenantId): request.Test =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${who.token}`).set('X-Tenant-Id', tenantId);

  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801812${String(seq).padStart(6, '0')}`;
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.12.0.${seq}`)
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
    owner = await signUp();
    manager = await signUp();
    worker = await signUp();
    stranger = await signUp();
    farmId = await newFarm();
    otherFarmId = await newFarm({ name: 'পদ্মা মৎস্য', type: 'FISH' });
    await join(manager, 'MANAGER', [farmId]);
    await join(worker, 'WORKER', [farmId]);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
  });

  describe('farms (FR-FRM-01, -11, -12)', () => {
    it('stores every detail and returns decimals as strings', async () => {
      const res = await call(owner, 'post', '/farms')
        .send({
          ...FARM,
          unionName: 'মাওনা',
          address: 'শ্রীপুর রোড',
          geo: { lat: '24.201', lng: '90.478' },
          registrations: [{ authority: 'DLS', number: 'DLS-12345', expiresOn: '2027-06-30' }],
          powerBackup: { type: 'GENERATOR', capacityKva: '5' },
          contactMobile: '01712345678',
        })
        .expect(201);
      expect(res.body.data).toEqual({
        id: expect.any(String),
        ...FARM,
        unionName: 'মাওনা',
        address: 'শ্রীপুর রোড',
        geo: { lat: '24.201000', lng: '90.478000' },
        registrations: [{ authority: 'DLS', number: 'DLS-12345', expiresOn: '2027-06-30' }],
        powerBackup: { type: 'GENERATOR', capacityKva: '5.00' },
        contactMobile: '+8801712345678',
        status: 'ACTIVE',
        version: 1,
        createdAt: '2026-12-27T19:00:00.000Z',
        updatedAt: expect.any(String),
      });
      const read = await call(owner, 'get', `/farms/${res.body.data.id as string}`).expect(200);
      expect(read.body.data).toEqual(res.body.data);
    });

    it('refuses incomplete or malformed farms', async () => {
      const bad: Record<string, unknown>[] = [
        { name: ' ' },
        { name: null },
        { type: 'DAIRY' },
        { district: undefined },
        { geo: { lat: '91', lng: '90' } },
        { geo: { lat: 24.2, lng: 90.4 } },
        { registrations: [{ authority: 'DLS', number: 'x', expiresOn: '2027-02-30' }] },
        { registrations: null },
        { powerBackup: { type: 'WIND' } },
        { contactMobile: '12345' },
        { status: 'ACTIVE' },
      ];
      for (const body of bad) {
        const res = await call(owner, 'post', '/farms').send({ ...FARM, ...body });
        expect([body, res.status]).toEqual([body, 400]);
      }
    });

    it('creates a client id once: a retry returns the farm, other data is a conflict', async () => {
      const id = uuid7();
      const send = (who: Account, body: Record<string, unknown> = {}) =>
        call(who, 'post', '/farms', who.tenantId).send({
          id,
          ...FARM,
          geo: { lat: '24', lng: '90' },
          ...body,
        });
      const [first, second] = await Promise.all([send(owner), send(owner)]);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body.data).toEqual(first.body.data);
      expect((await send(owner, { name: 'অন্য' }).expect(409)).body.error.code).toBe('DUPLICATE_CLIENT_ID');
      // The id is taken by another tenant: refused without showing that farm.
      const foreign = await send(stranger).expect(409);
      expect(foreign.body.error.details).toEqual([{ field: 'id', issue: 'taken' }]);
    });

    it('edits with a version: keeps what is left out, clears null, refuses a stale version', async () => {
      const id = await newFarm({ address: 'পুরোনো', powerBackup: { type: 'IPS' } });
      const path = `/farms/${id}`;
      const missing = await call(owner, 'patch', path).send({ name: 'ক' }).expect(400);
      expect(missing.body.error.details).toEqual([{ field: 'version', issue: 'required' }]);
      await call(owner, 'patch', path).send({ version: 1, name: null }).expect(400);

      const edited = await call(owner, 'patch', path)
        .set('If-Match', '"1"')
        .send({ name: 'নতুন', address: null });
      expect(edited.status).toBe(200);
      expect(edited.body.data).toMatchObject({
        name: 'নতুন',
        address: null,
        powerBackup: { type: 'IPS', capacityKva: null },
        version: 2,
      });
      const stale = await call(owner, 'patch', path).send({ version: 1, name: 'ক' }).expect(409);
      expect(stale.body.error.code).toBe('VERSION_CONFLICT');
      expect(stale.body.error.details).toEqual([{ field: 'version', issue: 'stale', current: 2 }]);
      // Nothing changed: no new version.
      const same = await call(owner, 'patch', path).send({ version: 2, name: 'নতুন' }).expect(200);
      expect(same.body.data.version).toBe(2);
    });

    it('pages through the farms once each and refuses a forged cursor', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = cursor ? `&cursor=${cursor}` : '';
        const res: request.Response = await call(owner, 'get', `/farms?limit=2${query}`).expect(200);
        expect(res.body.meta).toMatchObject({ limit: 2, total: null });
        seen.push(...(res.body.data as { id: string }[]).map((f) => f.id));
        cursor = res.body.meta.nextCursor as string | null;
      } while (cursor);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toEqual(expect.arrayContaining([farmId, otherFarmId]));
      const forged = Buffer.from(JSON.stringify(['x', 'y'])).toString('base64url');
      await call(owner, 'get', `/farms?cursor=${forged}`).expect(400);
      await call(owner, 'get', '/farms?limit=201').expect(400);
    });
  });

  describe('units (FR-FRM-02..04)', () => {
    it('normalises the area and starts EMPTY', async () => {
      const res = await call(owner, 'post', `/farms/${farmId}/units`)
        .send({ ...SHED, depthM: null, waterSource: null, allowMultipleActiveBatches: false })
        .expect(201);
      expect(res.body.data).toEqual({
        id: expect.any(String),
        farmId,
        name: 'শেড ১',
        type: 'SHED',
        capacity: 1200,
        area: { value: '1200.000', unit: 'SQFT' },
        areaSqm: '111.484',
        depthM: null,
        waterSource: null,
        status: 'EMPTY',
        allowMultipleActiveBatches: false,
        lastCycleEnd: null,
        version: 1,
        createdAt: '2026-12-27T19:00:00.000Z',
        updatedAt: expect.any(String),
      });
    });

    it('uses the tenant’s bigha for new areas and keeps older ones', async () => {
      const pond = { name: 'পুকুর ১', type: 'POND', capacity: null, area: { value: '2', unit: 'BIGHA' } };
      const before = await newUnit(otherFarmId, pond);
      const settings = (json: string): Promise<number> =>
        admin.$executeRawUnsafe(
          'UPDATE tenant SET settings = $1::jsonb WHERE id = $2::uuid',
          json,
          owner.tenantId,
        );
      await settings('{"bighaDecimals":30}');
      const after = await newUnit(otherFarmId, pond);
      await settings('{}');
      const sqm = async (id: string): Promise<unknown> =>
        (await call(owner, 'get', `/units/${id}`).expect(200)).body.data.areaSqm;
      expect(await sqm(before)).toBe('2670.928');
      expect(await sqm(after)).toBe('2428.116');
    });

    it('refuses a shed without capacity and bad areas', async () => {
      const send = (body: Record<string, unknown>) =>
        call(owner, 'post', `/farms/${farmId}/units`).send({ ...SHED, ...body });
      const noCapacity = await send({ capacity: undefined }).expect(400);
      expect(noCapacity.body.error.details).toEqual([{ field: 'capacity', issue: 'requiredForShed' }]);
      for (const body of [
        { capacity: 0 },
        { capacity: 1.5 },
        { area: undefined },
        { area: { value: '0', unit: 'SQM' } },
        { area: { value: 12, unit: 'SQM' } },
        { area: { value: '0.001', unit: 'SQFT' } },
        { area: { value: '5', unit: 'ACRE' } },
        { type: 'BARN' },
        { status: 'ACTIVE' },
      ]) {
        const res = await send(body);
        expect([body, res.status]).toEqual([body, 400]);
      }
    });

    it('creates a client id once, within its farm', async () => {
      const id = uuid7();
      await newUnit(farmId, { id });
      await newUnit(farmId, { id });
      await call(owner, 'post', `/farms/${otherFarmId}/units`)
        .send({ ...SHED, id })
        .expect(409);
    });

    it('edits a unit and recalculates its area', async () => {
      const path = `/units/${await newUnit(farmId)}`;
      const res = await call(manager, 'patch', path)
        .send({ version: 1, name: 'শেড ২', area: { value: '50', unit: 'DECIMAL' }, depthM: '1.5' })
        .expect(200);
      expect(res.body.data).toMatchObject({
        name: 'শেড ২',
        capacity: 1200,
        areaSqm: '2023.430',
        depthM: '1.50',
        version: 2,
      });
      await call(manager, 'patch', path).send({ version: 1, name: 'ক' }).expect(409);
      await call(manager, 'patch', path).send({ version: 2, capacity: null }).expect(400);
      await call(manager, 'patch', path).send({ version: 2, area: null }).expect(400);
      await call(manager, 'patch', path).send({ version: 2, type: 'POND', capacity: null }).expect(200);
    });
  });

  describe('unit status (FR-FRM-05)', () => {
    it('moves through the cycle, dates its end in Dhaka and logs each change once', async () => {
      const id = await newUnit(farmId);
      const to = (status: string, note?: string) =>
        call(manager, 'post', `/units/${id}/status`).send({ status, ...(note ? { note } : {}) });
      await to('PREPARING').expect(200);
      await to('ACTIVE').expect(200);
      const back = await to('PREPARING').expect(400);
      expect(back.body.error.details).toEqual([
        {
          field: 'status',
          issue: 'transition',
          from: 'ACTIVE',
          allowed: ['EMPTY', 'CLEANING', 'RESTING', 'MAINTENANCE'],
        },
      ]);
      const cleaning = await to('CLEANING', 'ব্যাচ শেষ').expect(200);
      expect(cleaning.body.data).toMatchObject({ status: 'CLEANING', lastCycleEnd: '2026-12-28' });
      const again = await to('CLEANING').expect(200);
      expect(again.body.data.version).toBe(cleaning.body.data.version);
      await to('ACTIVE').expect(400);
      await to('SLEEPING').expect(400);

      const log = await admin.$queryRawUnsafe<Record<string, unknown>[]>(
        `SELECT from_status::text, to_status::text, note, changed_by::text FROM unit_status_log
          WHERE unit_id = $1::uuid ORDER BY unit_status_log.from_status`,
        id,
      );
      const by = { changed_by: manager.userId };
      expect(log).toEqual([
        { from_status: 'EMPTY', to_status: 'PREPARING', note: null, ...by },
        { from_status: 'PREPARING', to_status: 'ACTIVE', note: null, ...by },
        { from_status: 'ACTIVE', to_status: 'CLEANING', note: 'ব্যাচ শেষ', ...by },
      ]);
    });

    it('filters the unit list by status', async () => {
      const farm = await newFarm();
      const active = await newUnit(farm);
      await newUnit(farm);
      await call(owner, 'post', `/units/${active}/status`).send({ status: 'ACTIVE' }).expect(200);
      const res = await call(owner, 'get', `/farms/${farm}/units?status=ACTIVE`).expect(200);
      expect((res.body.data as { id: string }[]).map((u) => u.id)).toEqual([active]);
      expect((await call(owner, 'get', `/farms/${farm}/units`).expect(200)).body.data).toHaveLength(2);
      await call(owner, 'get', `/farms/${farm}/units?status=x`).expect(400);
    });
  });

  describe('who may do what (FR-USR-02, AC-11)', () => {
    it('hides another tenant’s farms and units: 404 on every route', async () => {
      const unitId = await newUnit(farmId);
      const own = stranger.tenantId;
      const routes: [Method, string, Record<string, unknown>][] = [
        ['get', `/farms/${farmId}`, {}],
        ['patch', `/farms/${farmId}`, { version: 1, name: 'x' }],
        ['delete', `/farms/${farmId}`, {}],
        ['get', `/farms/${farmId}/units`, {}],
        ['post', `/farms/${farmId}/units`, SHED],
        ['get', `/units/${unitId}`, {}],
        ['patch', `/units/${unitId}`, { version: 1, name: 'x' }],
        ['post', `/units/${unitId}/status`, { status: 'ACTIVE' }],
      ];
      for (const [method, path, body] of routes) {
        const res = await call(stranger, method, path, own).send(body);
        expect([method, path, res.status]).toEqual([method, path, 404]);
      }
      expect((await call(stranger, 'get', '/farms', own).expect(200)).body.data).toEqual([]);
      // Nor through the owner's tenant id.
      await call(stranger, 'get', `/farms/${farmId}`).expect(403);
      await call(owner, 'get', '/units/not-a-uuid').expect(404);
    });

    it('shows members their assigned farms only', async () => {
      for (const who of [manager, worker]) {
        const res = await call(who, 'get', '/farms').expect(200);
        expect((res.body.data as { id: string }[]).map((f) => f.id)).toEqual([farmId]);
        await call(who, 'get', `/farms/${otherFarmId}`).expect(404);
      }
      await call(worker, 'get', `/units/${await newUnit(otherFarmId)}`).expect(404);
    });

    it('lets managers edit but not create or delete farms, and workers only read', async () => {
      const unitId = await newUnit(farmId);
      await call(manager, 'post', '/farms').send(FARM).expect(403);
      await call(manager, 'delete', `/farms/${farmId}`).expect(403);
      await call(manager, 'post', `/farms/${farmId}/units`).send(SHED).expect(201);
      await call(worker, 'get', `/units/${unitId}`).expect(200);
      await call(worker, 'patch', `/farms/${farmId}`).send({ version: 1, name: 'x' }).expect(403);
      await call(worker, 'post', `/farms/${farmId}/units`).send(SHED).expect(403);
      await call(worker, 'patch', `/units/${unitId}`).send({ version: 1, name: 'x' }).expect(403);
      await call(worker, 'post', `/units/${unitId}/status`).send({ status: 'ACTIVE' }).expect(403);
    });

    it('limits a member to the units they were invited to', async () => {
      const mine = await newUnit(farmId);
      const notMine = await newUnit(farmId);
      const limited = await signUp();
      await invite({
        mobile: limited.mobile,
        role: 'MANAGER',
        farmIds: [otherFarmId],
        unitIds: [mine],
      }).expect(400);
      const invited = await invite({
        mobile: limited.mobile,
        role: 'MANAGER',
        farmIds: [farmId],
        unitIds: [mine],
      }).expect(201);
      const farms = [{ farmId, unitIds: [mine] }];
      expect(invited.body.data.farms).toEqual(farms);
      const team = await call(owner, 'get', '/users').expect(200);
      expect(
        (team.body.data as { mobile: string; farms: unknown }[]).find((m) => m.mobile === limited.mobile)
          ?.farms,
      ).toEqual(farms);

      await accept(limited);
      const list = await call(limited, 'get', `/farms/${farmId}/units`).expect(200);
      expect((list.body.data as { id: string }[]).map((u) => u.id)).toEqual([mine]);
      await call(limited, 'get', `/units/${mine}`).expect(200);
      const denied = await call(limited, 'get', `/units/${notMine}`).expect(403);
      expect(denied.body.error.code).toBe('FORBIDDEN_FARM');
      await call(limited, 'post', `/farms/${farmId}/units`).send(SHED).expect(403);
    });
  });

  describe('deleting a farm (SRS §7.3)', () => {
    it('refuses while a unit is active, then hides the farm, its units and assignments', async () => {
      const farm = await newFarm();
      const unit = await newUnit(farm);
      const member = await signUp();
      await join(member, 'WORKER', [farm]);
      const late = await signUp();
      await invite({ mobile: late.mobile, role: 'WORKER', farmIds: [farm, farmId], unitIds: [unit] }).expect(
        201,
      );

      await call(owner, 'post', `/units/${unit}/status`).send({ status: 'ACTIVE' }).expect(200);
      const busy = await call(owner, 'delete', `/farms/${farm}`).expect(400);
      expect(busy.body.error.details).toEqual([
        { field: 'farmId', issue: 'hasActiveUnits', unitIds: [unit] },
      ]);
      await call(owner, 'post', `/units/${unit}/status`).send({ status: 'EMPTY' }).expect(200);
      await call(owner, 'delete', `/farms/${farm}`).expect(204);

      await call(owner, 'get', `/farms/${farm}`).expect(404);
      await call(owner, 'get', `/farms/${farm}/units`).expect(404);
      await call(owner, 'get', `/units/${unit}`).expect(404);
      await call(owner, 'delete', `/farms/${farm}`).expect(404);
      expect((await call(member, 'get', '/me/permissions').expect(200)).body.data.farms).toEqual([]);
      const rows = await admin.$queryRawUnsafe<unknown[]>(
        'SELECT 1 FROM unit WHERE id = $1::uuid AND deleted_at IS NOT NULL',
        unit,
      );
      expect(rows).toHaveLength(1);

      // An invitation sent before still works, without the deleted farm.
      await accept(late);
      expect((await call(late, 'get', '/me/permissions').expect(200)).body.data.farms).toEqual([
        { farmId, unitIds: null },
      ]);
    });
  });
});
