import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import request from 'supertest';

import { seedCatalog } from '../../prisma/seed/catalog';
import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { mp4 } from '../helpers/mp4';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from '../helpers/app';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

/** B17 end to end on a real database and folder (APIEndpoint §27; FR-SYN-06, FR-DLY-02, NFR-SEC-09). */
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
const CAUSES = ['0193d000-0006-7000-8000-000000000001', '0193d000-0006-7000-8000-000000000002'];
const CHUNK = 256 * 1024;
const TODAY = '2026-12-29';

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

describe('Media (B17) over HTTP', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: NestExpressApplication;
  let sms: FakeSmsAdapter;
  let folder: string;
  const clock = new FixedClock('2026-12-29T06:00:00Z');
  let seq = 0;

  let owner: Account;
  let worker: Account;
  let second: Account;
  let limited: Account;
  let accountant: Account;
  let stranger: Account;
  let farmId: string;
  let batchId: string;
  let limitedBatch: string;
  /** A noisy photo of several chunks. */
  let photo: Buffer;
  let small: Buffer;

  const api = () => request(app.getHttpServer());
  type Method = 'get' | 'post' | 'put' | 'patch';
  const call = (who: Account, method: Method, path: string, tenantId = owner.tenantId): request.Test =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${who.token}`).set('X-Tenant-Id', tenantId);

  async function signUp(): Promise<Account> {
    seq += 1;
    const mobile = `+8801817${String(seq).padStart(6, '0')}`;
    const otp = await api()
      .post('/api/v1/auth/otp/request')
      .set('X-Forwarded-For', `10.17.0.${seq}`)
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
  async function join_(who: Account, role: string, farmIds: string[], unitIds: string[] = []): Promise<void> {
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
  const newBatch = async (unitId: string): Promise<string> =>
    (await call(owner, 'post', '/batches').send(placed(unitId)).expect(201)).body.data.id as string;

  type Body = Record<string, unknown>;
  const announce = (file: Buffer, body: Body = {}): Body => ({
    id: uuid7(),
    fileName: 'photo_01.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: file.length,
    sha256: sha256(file),
    purpose: 'MORTALITY',
    ...body,
  });
  const start = (who: Account, body: Body): request.Test => call(who, 'post', '/media/uploads').send(body);
  const send = (who: Account, uploadId: string, index: number | string, body: Buffer): request.Test =>
    call(who, 'put', `/media/uploads/${uploadId}/chunks/${index}`)
      .set('Content-Type', 'application/octet-stream')
      .send(body);
  const piece = (file: Buffer, i: number): Buffer => file.subarray(i * CHUNK, (i + 1) * CHUNK);
  const complete = (who: Account, uploadId: string): request.Test =>
    call(who, 'post', `/media/uploads/${uploadId}/complete`);

  /** Sends everything but does not complete. */
  async function sent(
    who: Account,
    file: Buffer,
    body: Body = {},
  ): Promise<{ uploadId: string; id: string }> {
    const wanted = announce(file, body);
    const { uploadId, totalChunks } = (await start(who, wanted).expect(201)).body.data;
    for (let i = 0; i < totalChunks; i++) await send(who, uploadId, i, piece(file, i)).expect(200);
    return { uploadId, id: wanted['id'] as string };
  }
  async function uploaded(who: Account, file: Buffer, body: Body = {}): Promise<string> {
    const { uploadId, id } = await sent(who, file, body);
    await complete(who, uploadId).expect(200);
    return id;
  }
  const record = (who: Account, batch: string, photoMediaIds: string[], body: Body = {}): request.Test =>
    call(who, 'post', `/batches/${batch}/daily-records`).send({
      recordDate: TODAY,
      mortality: 2,
      mortalityDetails: [{ causeId: CAUSES[0], count: 1, photoMediaIds }],
      ...body,
    });
  const issue = (res: request.Response): Body => ({
    code: res.body.error.code as string,
    ...(res.body.error.details as Body[])[0],
  });
  const raw = (path: string): request.Test => api().get(path).buffer(true).parse(binary);
  const binary = (res: request.Response, done: (e: Error | null, b: Buffer) => void): void => {
    const parts: Buffer[] = [];
    const stream = res as unknown as NodeJS.ReadableStream;
    stream.on('data', (c: Buffer) => parts.push(c));
    stream.on('end', () => done(null, Buffer.concat(parts)));
  };

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'khamarpro-media-'));
    photo = await sharp(randomBytes(700 * 500 * 3), { raw: { width: 700, height: 500, channels: 3 } })
      .jpeg({ quality: 95 })
      .toBuffer();
    small = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#a33' } })
      .jpeg()
      .toBuffer();
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    await seedCatalog(admin);
    ({ app } = await createTestApp({
      env: {
        DATABASE_URL: db.appUrl,
        STORAGE_LOCAL_DIR: folder,
        JWT_PRIVATE_KEY: pem(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
        JWT_PUBLIC_KEY: pem(keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
        JWT_KID: 'test',
        TRUST_PROXY: 'true',
      },
      overrides: [{ provide: CLOCK, useValue: clock }],
    }));
    sms = app.get<FakeSmsAdapter>(SMS_PORT);
    owner = await signUp();
    worker = await signUp();
    second = await signUp();
    limited = await signUp();
    accountant = await signUp();
    stranger = await signUp();
    farmId = await newFarm();
    batchId = await newBatch(await newUnit(farmId));
    const limitedUnit = await newUnit(farmId);
    limitedBatch = await newBatch(limitedUnit);
    await join_(worker, 'WORKER', [farmId]);
    await join_(second, 'WORKER', [farmId]);
    await join_(limited, 'WORKER', [farmId], [limitedUnit]);
    await join_(accountant, 'ACCOUNTANT', [farmId]);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.$disconnect();
    await db?.stop();
    await rm(folder, { recursive: true, force: true });
  });

  describe('uploading (FR-SYN-06)', () => {
    it('continues after an interruption with only the missing chunks', async () => {
      expect(photo.length).toBeGreaterThan(CHUNK);
      const body = announce(photo);
      const total = Math.ceil(photo.length / CHUNK);
      const first = (await start(worker, body).expect(201)).body.data;
      expect(first).toEqual({
        uploadId: expect.any(String),
        mediaId: body['id'],
        status: 'UPLOADING',
        chunkSize: CHUNK,
        totalChunks: total,
        uploadedChunks: [],
      });
      const last = total - 1;
      const res = await send(worker, first.uploadId, last, piece(photo, last)).expect(200);
      expect(res.body.data).toEqual({ uploadedChunks: [last] });

      expect(issue(await complete(worker, first.uploadId).expect(400))).toEqual({
        code: 'VALIDATION_FAILED',
        field: 'chunks',
        issue: 'missing',
        missing: Array.from({ length: last }, (_, i) => i),
      });
      const again = (await start(worker, body).expect(201)).body.data;
      expect(again).toEqual({ ...first, uploadedChunks: [last] });
      // Side by side, and one of them twice.
      const rest = Array.from({ length: last }, (_, i) => i);
      await Promise.all(
        [...rest, 0].map((i) => send(worker, first.uploadId, i, piece(photo, i)).expect(200)),
      );
      expect((await start(worker, body).expect(201)).body.data.uploadedChunks).toHaveLength(total);
      const done = await complete(worker, first.uploadId).expect(200);
      expect(done.body.data).toEqual({ mediaId: body['id'] });

      // A lost answer: everything may be repeated.
      await complete(worker, first.uploadId).expect(200);
      await send(worker, first.uploadId, 0, piece(photo, 0)).expect(200);
      expect((await start(worker, body).expect(201)).body.data.status).toBe('READY');
      // The chunks are gone from the disk.
      const left = await readdir(join(folder, 'media/uploads', first.uploadId));
      expect(left).toEqual([]);
    });

    it('stores the file once when it is completed twice at the same time', async () => {
      const { uploadId, id } = await sent(worker, small);
      const before = await stored();
      const results = await Promise.all([complete(worker, uploadId), complete(worker, uploadId)]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      const row = await admin.media.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: 'READY', sha256: sha256(small), uploadedBy: worker.userId });
      expect(row.storageKey).toMatch(new RegExp(`^tenant/${owner.tenantId}/2026/12/[0-9a-f-]{36}$`));
      expect((await stored()).length).toBe(before.length + 2); // the file and its thumbnail
    });

    it('asks for all chunks again when the hash is wrong', async () => {
      const wanted = announce(small, { sha256: sha256(photo) });
      const { uploadId } = (await start(worker, wanted).expect(201)).body.data;
      await send(worker, uploadId, 0, small).expect(200);
      expect(issue(await complete(worker, uploadId).expect(400))).toMatchObject({
        field: 'sha256',
        issue: 'mismatch',
      });
      expect((await start(worker, wanted).expect(201)).body.data).toMatchObject({
        status: 'UPLOADING',
        uploadedChunks: [],
      });
    });

    it('asks again for a chunk that is no longer on the disk', async () => {
      const { uploadId } = await sent(worker, photo);
      await rm(join(folder, 'media/uploads', uploadId, '1'));
      expect(issue(await complete(worker, uploadId).expect(400))).toMatchObject({ missing: [1] });
      await send(worker, uploadId, 1, piece(photo, 1)).expect(200);
      await complete(worker, uploadId).expect(200);
    });

    it('checks every chunk', async () => {
      const { uploadId } = (await start(worker, announce(small)).expect(201)).body.data;
      const refused = async (index: number | string, body: Buffer): Promise<Body> =>
        issue(await send(worker, uploadId, index, body).expect(400));
      expect(await refused(1, small)).toMatchObject({ field: 'index', issue: 'max', limit: 0 });
      expect(await refused('-1', small)).toMatchObject({ field: 'index', issue: 'isInt' });
      expect(await refused(0, small.subarray(1))).toMatchObject({ field: 'body', issue: 'length' });
      const json = await call(worker, 'put', `/media/uploads/${uploadId}/chunks/0`)
        .send({ a: 1 })
        .expect(400);
      expect(issue(json)).toMatchObject({ field: 'Content-Type' });
      const large = await send(worker, uploadId, 0, Buffer.alloc(CHUNK + 1)).expect(413);
      expect(large.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('refuses an id with other content, also from another tenant', async () => {
      const body = announce(small);
      await start(worker, body).expect(201);
      for (const [who, other, tenantId] of [
        [worker, { ...body, sizeBytes: 5 }, owner.tenantId],
        [second, body, owner.tenantId],
        [stranger, body, stranger.tenantId],
      ] as const) {
        const res = await call(who, 'post', '/media/uploads', tenantId).send(other).expect(409);
        expect(res.body.error.code).toBe('DUPLICATE_CLIENT_ID');
      }
    });

    it('lets only the uploader go on', async () => {
      const { uploadId } = (await start(worker, announce(small)).expect(201)).body.data;
      for (const who of [owner, second]) {
        await send(who, uploadId, 0, small).expect(404);
        await complete(who, uploadId).expect(404);
      }
      await call(stranger, 'post', `/media/uploads/${uploadId}/complete`, stranger.tenantId).expect(404);
    });
  });

  describe('what is refused (NFR-SEC-09)', () => {
    it.each([
      ['a type', { mimeType: 'image/svg+xml' }, 'MEDIA_TYPE_NOT_ALLOWED', 'mimeType'],
      ['a size', { sizeBytes: 10 * 1024 * 1024 + 1 }, 'VALIDATION_FAILED', 'sizeBytes'],
      ['no size', { sizeBytes: 0 }, 'VALIDATION_FAILED', 'sizeBytes'],
      ['a hash', { sha256: 'abc' }, 'VALIDATION_FAILED', 'sha256'],
      ['an id', { id: '1' }, 'VALIDATION_FAILED', 'id'],
      ['a purpose without records', { purpose: 'RECEIPT' }, 'VALIDATION_FAILED', 'purpose'],
      ['an unknown field', { batchId: uuid7() }, 'VALIDATION_FAILED', 'batchId'],
    ])('%s, before anything is sent', async (_name, body, code, field) => {
      expect(issue(await start(worker, announce(small, body)).expect(400))).toMatchObject({ code, field });
    });

    it.each<[string, () => Buffer, string, string]>([
      ['a page', () => Buffer.from('<script>alert(1)</script>'), 'image/jpeg', 'contentMismatch'],
      ['half a photo', () => photo.subarray(0, 100_000), 'image/jpeg', 'unreadable'],
      ['a long video', () => mp4(45), 'video/mp4', 'tooLong'],
    ])('%s, for good', async (_name, file, mimeType, why) => {
      const { uploadId, id } = await sent(worker, file(), { mimeType });
      expect(issue(await complete(worker, uploadId).expect(400))).toMatchObject({
        code: 'MEDIA_TYPE_NOT_ALLOWED',
        issue: why,
      });
      expect(issue(await complete(worker, uploadId).expect(400))).toMatchObject({ issue: 'rejected' });
      expect(issue(await send(worker, uploadId, 0, small).expect(400))).toMatchObject({ issue: 'rejected' });
      expect(issue(await call(worker, 'get', `/media/${id}`).expect(404))).toMatchObject({
        issue: 'notReady',
        status: 'REJECTED',
      });
      expect(await readdir(join(folder, 'media/uploads', uploadId))).toEqual([]);
    });

    it('needs a login, a tenant and a role that records', async () => {
      await api().post('/api/v1/media/uploads').send(announce(small)).expect(401);
      await api()
        .post('/api/v1/media/uploads')
        .set('Authorization', `Bearer ${worker.token}`)
        .send(announce(small))
        .expect(400);
      const res = await start(accountant, announce(small)).expect(403);
      expect(issue(res)).toMatchObject({ code: 'FORBIDDEN_ROLE', capability: 'daily.create' });
    });
  });

  describe('reading a file', () => {
    it('redirects to a link that needs no login and ends after 5 minutes', async () => {
      const id = await uploaded(worker, photo);
      const res = await call(worker, 'get', `/media/${id}`).expect(302);
      expect(res.headers['cache-control']).toBe('no-store');
      const link = res.headers['location'] as string;
      const file = await raw(link).expect(200);
      expect(file.headers).toMatchObject({
        'content-type': 'image/jpeg',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=300',
      });
      expect(await sharp(file.body as Buffer).metadata()).toMatchObject({ format: 'jpeg', width: 700 });

      const thumb = (await call(worker, 'get', `/media/${id}/thumb`).expect(302)).headers[
        'location'
      ] as string;
      const picture = await raw(thumb).expect(200);
      expect(await sharp(picture.body as Buffer).metadata()).toMatchObject({ format: 'jpeg', width: 320 });

      await api().get(link.replace('image%2Fjpeg', 'text%2Fhtml')).expect(404);
      await api().get('/api/v1/storage/file').expect(404);
      clock.advance(5 * 60 * 1000);
      await api().get(link).expect(404);
    });

    it('serves parts of a video, without a thumbnail', async () => {
      const video = mp4(20);
      const id = await uploaded(worker, video, { mimeType: 'video/mp4' });
      const link = (await call(worker, 'get', `/media/${id}`).expect(302)).headers['location'] as string;
      const part = await raw(link).set('Range', 'bytes=4-7').expect(206);
      expect(part.headers['content-type']).toBe('video/mp4');
      expect((part.body as Buffer).toString()).toBe('ftyp');
      expect(issue(await call(worker, 'get', `/media/${id}/thumb`).expect(404))).toMatchObject({
        issue: 'noThumbnail',
      });
    });

    it('answers 404 when the file has left the disk', async () => {
      const id = await uploaded(worker, small);
      const link = (await call(worker, 'get', `/media/${id}`).expect(302)).headers['location'] as string;
      const { storageKey } = await admin.media.findUniqueOrThrow({ where: { id } });
      await rm(join(folder, 'media', storageKey ?? ''));
      const res = await api().get(link).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('is only for the uploader until a record names it, then for who sees the record', async () => {
      const id = await uploaded(worker, small);
      const status = async (who: Account, tenantId = owner.tenantId): Promise<number> =>
        (await call(who, 'get', `/media/${id}`, tenantId)).status;
      expect(await status(worker)).toBe(302);
      expect(await status(owner)).toBe(404);

      await record(worker, batchId, [id]).expect(201);
      for (const who of [owner, worker, second, accountant]) expect(await status(who)).toBe(302);
      expect(await status(limited)).toBe(403);
      expect(await status(stranger, stranger.tenantId)).toBe(404);
      await call(owner, 'get', `/media/${uuid7()}`).expect(404);
      await call(owner, 'get', '/media/nope').expect(404);
    });

    it('cannot be opened by naming the file of somebody else', async () => {
      const id = await uploaded(worker, small);
      const res = await record(limited, limitedBatch, [id]).expect(400);
      expect(issue(res)).toMatchObject({ field: 'photoMediaIds', issue: 'notFound', mediaIds: [id] });

      // Named before the upload, when nobody can know whose it will be.
      const later = uuid7();
      await record(limited, limitedBatch, [later]).expect(201);
      await uploaded(worker, small, { id: later });
      await call(limited, 'get', `/media/${later}`).expect(404);
      await call(worker, 'get', `/media/${later}`).expect(302);
    });
  });

  describe('photos of deaths (FR-DLY-02, M-42)', () => {
    const photosOf = async (entryId: string): Promise<Body[]> =>
      (await call(owner, 'get', `/daily-records/${entryId}`).expect(200)).body.data
        .mortalityDetails as Body[];

    it('may follow the record, and an edit keeps them', async () => {
      const id = uuid7();
      const body = { id: uuid7() };
      const saved = (await record(worker, batchId, [id.toUpperCase()], body).expect(201)).body.data;
      const waiting = [{ causeId: CAUSES[0], count: 1, photos: [{ mediaId: id, status: 'UPLOADING' }] }];
      expect(saved.mortalityDetails).toEqual(waiting);
      // The same record again is safe, with other photos it is not.
      expect((await record(worker, batchId, [id], body).expect(201)).body.data.mortalityDetails).toEqual(
        waiting,
      );
      expect((await record(worker, batchId, [uuid7()], body).expect(409)).body.error.code).toBe(
        'DUPLICATE_CLIENT_ID',
      );
      await uploaded(worker, small, { id });
      const ready = [{ mediaId: id, status: 'READY' }];
      expect(await photosOf(saved.id)).toEqual([{ causeId: CAUSES[0], count: 1, photos: ready }]);

      await call(worker, 'patch', `/daily-records/${saved.id}`)
        .send({ version: saved.version, mortalityDetails: [{ causeId: CAUSES[0], count: 2 }] })
        .expect(200);
      expect(await photosOf(saved.id)).toEqual([{ causeId: CAUSES[0], count: 2, photos: ready }]);
      const list = await call(owner, 'get', `/batches/${batchId}/daily-records`).expect(200);
      const entries = list.body.data[0].entries as Body[];
      expect(entries.find((e) => e['id'] === saved.id)?.['mortalityDetails']).toMatchObject([
        { photos: ready },
      ]);
    });

    it('come with a cause added later', async () => {
      const [a, b] = [uuid7(), uuid7()];
      const { id } = (await record(worker, batchId, [a]).expect(201)).body.data;
      const detail = { id: uuid7(), causeId: CAUSES[1], count: 1, photoMediaIds: [b] };
      const add = (body: Body): request.Test =>
        call(worker, 'post', `/daily-records/${id}/mortality-details`).send(body);
      await add(detail).expect(201);
      const res = await add(detail).expect(201);
      expect(res.body.data.mortalityDetails).toMatchObject([
        { causeId: CAUSES[0], photos: [{ mediaId: a }] },
        { causeId: CAUSES[1], photos: [{ mediaId: b }] },
      ]);
      await add({ ...detail, photoMediaIds: [a] }).expect(409);
    });

    it('are shown in the queue of late entries', async () => {
      const id = await uploaded(worker, small);
      const late = { recordDate: '2026-12-20', lateReason: 'কর্মী ছুটিতে ছিলেন' };
      const saved = (await record(worker, batchId, [id], late).expect(201)).body.data;
      const queue = await call(owner, 'get', '/approvals/late-entries').expect(200);
      const item = (queue.body.data as Body[]).find((a) => (a['entry'] as Body)['id'] === saved.id);
      expect(item?.['entry']).toMatchObject({
        mortalityDetails: [{ photos: [{ mediaId: id, status: 'READY' }] }],
      });
    });

    it('checks the list', async () => {
      const id = uuid7();
      for (const ids of [['x'], [id, id.toUpperCase()], Array.from({ length: 11 }, () => uuid7())]) {
        await record(worker, batchId, ids).expect(400);
      }
      const saved = (await record(worker, batchId, []).expect(201)).body.data;
      await call(worker, 'patch', `/daily-records/${saved.id}`)
        .send({
          version: saved.version,
          mortalityDetails: [{ causeId: CAUSES[0], count: 1, photoMediaIds: [id] }],
        })
        .expect(400);
    });
  });

  const stored = async (): Promise<string[]> => {
    const all = await readdir(join(folder, 'media'), { recursive: true, withFileTypes: true });
    return all.filter((e) => e.isFile() && !e.parentPath.includes('uploads')).map((e) => e.name);
  };
});
