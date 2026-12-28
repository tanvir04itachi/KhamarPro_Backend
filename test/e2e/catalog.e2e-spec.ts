import { generateKeyPairSync } from 'node:crypto';

import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { seedCatalog } from '../../prisma/seed/catalog';
import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/** B13 end to end on the seeded catalog (APIEndpoint §7; FR-BAT-10, FR-HLT-01, -09, -18, FR-AUD-04). */
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: string): string => k.replace(/\n/g, '\\n');

const LISTS = ['species', 'templates', 'symptoms', 'mortality-causes', 'products', 'units', 'alert-defaults'];

describe('Catalog (B13) over HTTP', () => {
  let db: TestDatabase;
  let writer: PrismaClient;
  let app: NestExpressApplication;
  let token: string;

  const api = () => request(app.getHttpServer());
  /** Signed in, without X-Tenant-Id: the catalog belongs to no tenant. */
  const get = (path: string): request.Test =>
    api().get(`/api/v1/catalog/${path}`).set('Authorization', `Bearer ${token}`);
  type Row = Record<string, unknown>;
  const list = async (path: string): Promise<Row[]> => (await get(path).expect(200)).body.data as Row[];
  const idOf = (row?: Row): string => row?.['id'] as string;
  const names = (rows: Row[], key = 'code'): unknown[] => rows.map((r) => r[key]);

  beforeAll(async () => {
    db = await startTestDatabase();
    writer = new PrismaClient({ datasourceUrl: db.appUrl });
    await seedCatalog(writer);
    ({ app } = await createTestApp({
      env: {
        DATABASE_URL: db.appUrl,
        JWT_PRIVATE_KEY: pem(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
        JWT_PUBLIC_KEY: pem(keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
      },
    }));
    const mobile = '+8801913000001';
    const otp = await api().post('/api/v1/auth/otp/request').send({ mobile, purpose: 'SIGNUP' }).expect(200);
    const text = app.get<FakeSmsAdapter>(SMS_PORT).lastTo(mobile)?.text ?? '';
    const verified = await api()
      .post('/api/v1/auth/otp/verify')
      .send({
        otpRequestId: otp.body.data.otpRequestId,
        code: /code: (\d{6})/.exec(text)?.[1],
        deviceId: uuid7(),
      })
      .expect(200);
    const signup = await api()
      .post('/api/v1/auth/signup')
      .send({
        signupToken: verified.body.data.signupToken,
        name: 'Farmer',
        language: 'bn',
        numerals: 'BN',
        tenantType: 'FARM',
        tenantName: 'Farm',
        acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
      })
      .expect(201);
    token = signup.body.data.accessToken as string;
  });

  afterAll(async () => {
    await app?.close();
    await writer?.$disconnect();
    await db?.stop();
  });

  it('needs a login', async () => {
    for (const path of ['version', ...LISTS]) await api().get(`/api/v1/catalog/${path}`).expect(401);
  });

  it('lists species with breeds, by group or category', async () => {
    const all = await list('species');
    expect(names(all)).toEqual(['BROILER', 'SONALI', 'RUI', 'TILAPIA']);
    expect(all[0]).toMatchObject({ category: 'BROILER', group: 'POULTRY', nameBn: 'ব্রয়লার' });
    expect(names(all[0]?.['breeds'] as Row[], 'name')).toEqual(['Cobb 500', 'Ross 308']);
    expect(names(await list('species?category=POULTRY'))).toEqual(['BROILER', 'SONALI']);
    expect(names(await list('species?category=SONALI'))).toEqual(['SONALI']);
    expect(names(await list('species?category=FISH'))).toEqual(['RUI', 'TILAPIA']);
    await get('species?category=CAMEL').expect(400);
  });

  it('offers the placeholder templates as DRAFT, by species or breed', async () => {
    const [broiler, , , tilapia] = await list('species');
    const all = await list('templates');
    expect(all.map((t) => [t['name'], t['version'], t['status']])).toEqual([
      ['Broiler', 1, 'DRAFT'],
      ['Sonali', 1, 'DRAFT'],
    ]);
    const breedId = idOf((broiler?.['breeds'] as Row[])[0]);
    expect(names(await list(`templates?speciesId=${idOf(broiler)}`), 'name')).toEqual(['Broiler']);
    // No template of its own, so the breed uses the one of its species.
    expect(names(await list(`templates?breedId=${breedId}`), 'name')).toEqual(['Broiler']);
    expect(await list(`templates?speciesId=${idOf(tilapia)}`)).toEqual([]);
    expect(await list(`templates?speciesId=${idOf(tilapia)}&breedId=${breedId}`)).toEqual([]);
    await get('templates?speciesId=BROILER').expect(400);
  });

  it('returns the content of a template, and 404 for anything not in use', async () => {
    const [broiler, sonali] = await list('templates');
    const detail = (await get(`templates/${idOf(broiler)}`).expect(200)).body.data;
    expect(detail).toMatchObject({ status: 'DRAFT', effectiveFrom: null, thresholds: {} });
    expect(detail.source).toMatch(/^PLACEHOLDER/);
    expect(detail.curves[1]).toEqual({ day: 7, weightG: '190', feedGPerDay: '35', cumFcr: '0.90' });
    expect(names(detail.schedule)).toContain('GUMBORO');
    expect(names(detail.feedPhases)).toEqual(['STARTER', 'GROWER', 'FINISHER']);
    expect((await get(`templates/${idOf(sonali)}`).expect(200)).body.data.curves).toEqual([]);
    await get(`templates/${uuid7()}`).expect(404);
    await get('templates/broiler').expect(404);
  });

  it('lists symptoms of a group, also when asked by category', async () => {
    const rows = await list('symptoms?speciesCategory=POULTRY');
    expect(rows[0]).toMatchObject({ code: 'GREEN_DIARRHOEA', nameBn: 'পাতলা সবুজ পায়খানা', notifiable: true });
    expect(await list('symptoms?speciesCategory=BROILER')).toEqual(rows);
    expect(await list('symptoms?speciesCategory=SHRIMP')).toEqual([]);
  });

  it('searches products and never shows an unverified withdrawal period as zero', async () => {
    expect(names(await list('products?type=VACCINE'), 'name')).toEqual([
      'Gumboro vaccine',
      'Newcastle vaccine',
    ]);
    const [tylosin, ...rest] = await list('products?q=TYLO');
    expect(rest).toEqual([]);
    expect(tylosin).toMatchObject({ name: 'Tylosin', withdrawalDays: null, withdrawalVerified: false });
    for (const wildcard of ['%25', '_', '%5C']) expect(await list(`products?q=${wildcard}`)).toEqual([]);
    await get('products?type=POISON').expect(400);
  });

  it('returns causes, unit conversions and alert defaults', async () => {
    expect(names(await list('mortality-causes'))).toContain('HEAT_STROKE');
    expect(await list('units')).toContainEqual({
      fromUnit: 'MAUND',
      toUnit: 'KG',
      factor: '37.3242',
      region: null,
    });
    expect(await list('alert-defaults')).toContainEqual({
      type: 'MORTALITY_SPIKE',
      speciesGroup: 'POULTRY',
      params: { dailyPctAbove: '0.5', averageMultiplier: '2', averageDays: 3 },
      severity: 'CRITICAL',
      dedupeHours: 24,
    });
  });

  it.each(['version', ...LISTS])('answers 304 on /catalog/%s until the catalog changes', async (path) => {
    const first = await get(path).expect(200);
    const etag = first.headers['etag'] as string;
    expect(etag).toMatch(/^W\/"catalog-1-\d{4}-\d{2}-\d{2}\.\d+"$/);
    const same = await get(path).set('If-None-Match', etag).expect(304);
    expect(same.text).toBe('');

    await writer.$transaction([
      writer.$executeRaw`SELECT set_config('app.role', 'SUPER_ADMIN', true)`,
      writer.mortalityCause.create({
        data: { id: uuid7(), code: `TEST_${path}`, nameBn: 'পরীক্ষা', nameEn: 'Test' },
      }),
    ]);
    const changed = await get(path).set('If-None-Match', etag).expect(200);
    expect(changed.headers['etag']).not.toBe(etag);
  });
});
