import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CleanupService, JobRegistry } from '../../src/infrastructure/queue';
import { uuid7 } from '../../src/shared';
import { FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

/** B22 through the real app: what the modules enqueue, their processors, the cron endpoint, the cleanup. */
const SECRET = 'test-cron-secret';
const HOUR = 60 * 60 * 1000;

describe('Background jobs (B22) over HTTP', () => {
  let world: SyncWorld;
  let folder: string;
  let owner: Phone;
  let batch: string;

  const jobsOf = (batchId: string) => world.admin.jobOutbox.findMany({ where: { jobId: `kpi:${batchId}` } });
  const kpi = () => world.admin.batchKpi.findUniqueOrThrow({ where: { batchId: batch } });
  const refresh = (): Promise<void> =>
    world.service(JobRegistry).run('kpi-refresh', { tenantId: owner.tenantId, batchId: batch });
  const cleanup = (): Promise<void> => world.service(JobRegistry).run('cleanup', {});

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'khamarpro-jobs-'));
    world = await SyncWorld.start({
      CRON_SECRET: SECRET,
      STORAGE_LOCAL_DIR: folder,
      ACCESS_TOKEN_TTL_SEC: '9999999',
    });
    owner = await world.signUp();
    const farm = await world.create(owner, '/farms', FARM);
    batch = (await world.batch(owner, farm.id)).id;
  });

  afterEach(() => world.clock.set(NOW));

  afterAll(async () => {
    await world?.stop();
    if (folder) await rm(folder, { recursive: true, force: true });
  });

  describe('kpi-refresh', () => {
    it('is asked for with every change of a batch, once in 10 seconds', async () => {
      const [job, ...more] = await jobsOf(batch);
      expect(more).toEqual([]);
      expect(job).toMatchObject({
        queue: 'kpi-refresh',
        tenantId: owner.tenantId,
        payload: { tenantId: owner.tenantId, batchId: batch },
        runAt: new Date(new Date(NOW).getTime() + 10_000),
      });
      await world
        .call(owner, 'post', `/batches/${batch}/daily-records`, owner.tenantId)
        .send({
          id: uuid7(),
          recordDate: TODAY,
          mortality: 3,
          feed: [{ itemId: null, qty: '50', qtyUnit: 'KG' }],
        })
        .expect(201);
      expect((await jobsOf(batch)).map((j) => j.id)).toEqual([job?.id]);
    });

    it('is not asked for when the change was refused', async () => {
      await world.admin.jobOutbox.deleteMany();
      await world
        .call(owner, 'post', `/batches/${batch}/daily-records`, owner.tenantId)
        .send({ id: uuid7(), recordDate: TODAY, mortality: 5000 })
        .expect(422);
      expect(await jobsOf(batch)).toEqual([]);
    });

    it('leaves right figures alone, so the devices get nothing new', async () => {
      await refresh();
      const before = await kpi();
      await refresh();
      expect(await kpi()).toEqual(before);
      expect(before.population).toBe(997);
    });

    it('corrects stored figures and moves them to the present day', async () => {
      const right = await kpi();
      await world.admin.batchKpi.update({
        where: { batchId: batch },
        data: { population: 1, costToDate: '1' },
      });
      world.clock.advance(24 * HOUR);
      await refresh();
      expect(await kpi()).toMatchObject({
        population: 997,
        costToDate: right.costToDate,
        ageDays: right.ageDays + 1,
      });
    });

    it('does nothing for a batch of another tenant', async () => {
      const other = await world.signUp();
      const before = await kpi();
      world.clock.advance(48 * HOUR);
      await world.service(JobRegistry).run('kpi-refresh', { tenantId: other.tenantId, batchId: batch });
      expect(await kpi()).toEqual(before);
    });
  });

  describe('POST /internal/cron/tick', () => {
    it('needs the secret', async () => {
      await world.post('/internal/cron/tick').expect(401);
      await world.post('/internal/cron/tick').set('X-Cron-Secret', 'wrong').expect(401);
      await world.post('/internal/cron/tick').set('Authorization', `Bearer ${owner.token}`).expect(401);
      expect(await world.admin.cronRun.count()).toBe(0);
    });

    it('takes the due slots once', async () => {
      const tick = () => world.post('/internal/cron/tick').set('X-Cron-Secret', SECRET).expect(200);
      // NOW is 01:00 in Dhaka on the 28th, so the latest 03:30 was on the 27th.
      expect((await tick()).body.data).toEqual({
        taken: [
          { job: 'cleanup', slot: '2026-12-26T21:30:00.000Z', status: 'ENQUEUED' },
          { job: 'expense-allocation', slot: '2026-12-26T22:00:00.000Z', status: 'ENQUEUED' },
          { job: 'alerts-batches', slot: '2026-12-27T01:00:00.000Z', status: 'ENQUEUED' },
          { job: 'alerts-stock', slot: '2026-12-27T02:00:00.000Z', status: 'ENQUEUED' },
          { job: 'alerts-missing-entry', slot: NOW.replace('Z', '.000Z'), status: 'ENQUEUED' },
        ],
      });
      expect((await tick()).body.data).toEqual({ taken: [] });
      expect(await world.admin.jobOutbox.count({ where: { queue: 'cleanup' } })).toBe(1);
    });
  });

  describe('cleanup', () => {
    const start = async (file: Buffer, id = uuid7()): Promise<{ uploadId: string; mediaId: string }> =>
      (
        await world
          .call(owner, 'post', '/media/uploads', owner.tenantId)
          .send({
            id,
            purpose: 'MORTALITY',
            mimeType: 'application/pdf',
            sizeBytes: file.length,
            sha256: createHash('sha256').update(file).digest('hex'),
          })
          .expect((r) => expect([200, 201]).toContain(r.status))
      ).body.data as { uploadId: string; mediaId: string };
    const send = (uploadId: string, file: Buffer) =>
      world
        .call(owner, 'put', `/media/uploads/${uploadId}/chunks/0`, owner.tenantId)
        .set('Content-Type', 'application/octet-stream')
        .send(file);
    const complete = (uploadId: string) =>
      world.call(owner, 'post', `/media/uploads/${uploadId}/complete`, owner.tenantId);
    const pdf = (text: string): Buffer => Buffer.from(`%PDF-1.4\n${text}\n%%EOF\n`);

    it('deletes an upload nobody went on with for 24 hours, and it can be started again', async () => {
      const file = pdf('left alone');
      const left = await start(file);
      await send(left.uploadId, file).expect(200);
      const chunks = join(folder, 'media/uploads', left.uploadId);
      world.clock.advance(23 * HOUR);
      await cleanup();
      expect(await readdir(chunks)).toHaveLength(1);

      world.clock.advance(2 * HOUR);
      await cleanup();
      expect(await readdir(chunks)).toEqual([]);
      expect(await world.admin.media.count({ where: { id: left.mediaId } })).toBe(0);
      await complete(left.uploadId).expect(404);

      const again = await start(file, left.mediaId);
      expect(again).toMatchObject({ mediaId: left.mediaId, uploadedChunks: [] });
      await send(again.uploadId, file).expect(200);
      await complete(again.uploadId).expect(200);
    });

    it('keeps finished files, and uploads that go on', async () => {
      const [done, going] = [pdf('done'), pdf('going on')];
      const finished = await start(done);
      await send(finished.uploadId, done).expect(200);
      await complete(finished.uploadId).expect(200);
      const slow = await start(going);
      world.clock.advance(20 * HOUR);
      await send(slow.uploadId, going).expect(200);
      world.clock.advance(20 * HOUR);
      await cleanup();
      // A try to complete counts as going on, too: the cleanup after it finds nothing.
      await complete(slow.uploadId).expect(200);
      world.clock.advance(100 * HOUR);
      await cleanup();
      const left = await world.admin.media.findMany({
        where: { id: { in: [finished.mediaId, slow.mediaId] } },
        select: { status: true },
      });
      expect(left).toEqual([{ status: 'READY' }, { status: 'READY' }]);
    });

    it('forgets ops after 30 days, of every tenant, and login codes after one', async () => {
      const other = await world.signUp();
      const farmOf = (who: Phone) => world.one(who, op(who.tenantId, 'farm', 'INSERT', uuid7(), FARM));
      for (const who of [owner, other]) expect((await farmOf(who)).status).toBe('APPLIED');
      const count = async () => ({
        ops: await world.admin.syncOpLog.count(),
        codes: await world.admin.otpRequest.count(),
      });
      // The codes of the earlier sign-ups are gone already.
      const before = await count();
      expect(before).toEqual({ ops: 2, codes: 1 });
      world.clock.advance(23 * HOUR);
      await cleanup();
      expect(await count()).toEqual(before);
      world.clock.advance(2 * HOUR);
      await cleanup();
      expect(await count()).toEqual({ ops: 2, codes: 0 });
      world.clock.advance(30 * 24 * HOUR);
      await cleanup();
      expect(await count()).toEqual({ ops: 0, codes: 0 });
    });

    it('goes on after a task that failed, and then reports it', async () => {
      const ran: string[] = [];
      const service = world.service(CleanupService);
      service.register('test_bad', () => Promise.reject(new Error('disk')));
      service.register('test_next', () => {
        ran.push('next');
        return Promise.resolve(1);
      });
      await expect(cleanup()).rejects.toThrow('disk');
      expect(ran).toEqual(['next']);
      expect(() => service.register('test_next', () => Promise.resolve(0))).toThrow('Two cleanup tasks');
    });
  });
});
