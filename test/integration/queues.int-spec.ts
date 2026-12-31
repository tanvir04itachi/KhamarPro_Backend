import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';

import { type AppConfig } from '../../src/config/configuration';
import { CronRunRepository } from '../../src/infrastructure/cron/cron-run.repository';
import { CronRunner } from '../../src/infrastructure/cron/cron-runner.service';
import { SYSTEM_DB, tenantJobDb, TenantPrismaService } from '../../src/infrastructure/prisma';
import { type PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { JobRegistry, OutboxService } from '../../src/infrastructure/queue';
import { OutboxRepository } from '../../src/infrastructure/queue/outbox.repository';
import {
  DEFAULT_QUEUE_SETTINGS,
  type QueueSettings,
  WorkerRunner,
} from '../../src/infrastructure/queue/worker-runner.service';
import { type CronDefinition } from '../../src/jobs/crons';
import { FixedClock, SystemClock, uuid7 } from '../../src/shared';
import { deleteKeys, RedisProxy, testPrefix, testRedisUrl } from '../helpers/redis';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';
import { insertRow } from './rls/sql';

/** B22 on the local PostgreSQL and Memurai: the outbox, its relay, the worker and the cron slots. */
const [A, B] = [uuid7(), uuid7()];
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function until(what: string, done: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> {
  const end = performance.now() + ms;
  while (!(await done())) {
    if (performance.now() > end) throw new Error(`Timed out: ${what}`);
    await pause(20);
  }
}

describe('Background jobs (B22)', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  const repository = new OutboxRepository();
  const outbox = new OutboxService(repository, new SystemClock());
  const cleanUp: (() => Promise<void>)[] = [];

  const request = (batchId: string, options: { delayMs?: number; tenantId?: string } = {}): Promise<void> => {
    const { tenantId = A, ...rest } = options;
    return tenantDb.run(tenantJobDb(tenantId), (tx) =>
      outbox.enqueue(tx, 'kpi-refresh', { tenantId, batchId }, { jobId: `kpi:${batchId}`, ...rest }),
    );
  };
  const rowOf = (batchId: string) => admin.jobOutbox.findFirst({ where: { jobId: `kpi:${batchId}` } });
  const gone = (batchId: string) => async (): Promise<boolean> => (await rowOf(batchId)) === null;

  /** A worker with its own keys in Redis unless `prefix` is given. */
  function worker(
    run: (batchId: string) => Promise<void> | void,
    over: Partial<QueueSettings> & { redisUrl?: string } = {},
  ): { runner: WorkerRunner; prefix: string } {
    const { redisUrl = testRedisUrl(), prefix = testPrefix(), ...rest } = over;
    const registry = new JobRegistry();
    registry.register('kpi-refresh', async ({ batchId }) => run(batchId));
    const runner = new WorkerRunner(
      tenantDb,
      repository,
      registry,
      { redisUrl } as AppConfig,
      new SystemClock(),
      { ...DEFAULT_QUEUE_SETTINGS, pollMs: 30, recheckMs: 300, attempts: 3, backoffMs: 20, prefix, ...rest },
    );
    cleanUp.push(async () => {
      await runner.onModuleDestroy();
      await deleteKeys(prefix);
    });
    runner.start();
    return { runner, prefix };
  }

  beforeAll(async () => {
    Logger.overrideLogger(false);
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    for (const id of [A, B]) await insertRow(admin, 'tenant', { id, type: 'FARM', name: id });
  });

  afterEach(async () => {
    for (const stop of cleanUp.splice(0)) await stop();
    await admin.jobOutbox.deleteMany();
    await admin.cronRun.deleteMany();
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  describe('outbox', () => {
    it('saves the job with the transaction or not at all', async () => {
      const [kept, dropped] = [uuid7(), uuid7()];
      await request(kept);
      const failing = tenantDb.run(tenantJobDb(A), async (tx) => {
        await outbox.enqueue(
          tx,
          'kpi-refresh',
          { tenantId: A, batchId: dropped },
          { jobId: `kpi:${dropped}` },
        );
        throw new Error('rolled back');
      });
      await expect(failing).rejects.toThrow('rolled back');
      expect(await rowOf(kept)).toMatchObject({ tenantId: A, payload: { tenantId: A, batchId: kept } });
      expect(await rowOf(dropped)).toBeNull();
    });

    it('collects requests for the same work into one job, until it is sent', async () => {
      const batch = uuid7();
      await request(batch, { delayMs: 10_000 });
      const first = await rowOf(batch);
      await Promise.all([request(batch, { delayMs: 10_000 }), request(batch, { delayMs: 10_000 })]);
      const rows = await admin.jobOutbox.findMany({ where: { jobId: `kpi:${batch}` } });
      // The time stays that of the first, so steady changes cannot put the job off for ever.
      expect(rows.map((r) => [r.id, r.runAt])).toEqual([[first?.id, first?.runAt]]);

      await admin.jobOutbox.updateMany({ where: { id: first?.id ?? '' }, data: { sentAt: new Date() } });
      await request(batch);
      expect(await admin.jobOutbox.count({ where: { jobId: `kpi:${batch}` } })).toBe(2);
    });

    it('shows a tenant only its own jobs, and no tenant the schedule', async () => {
      await request(uuid7());
      await request(uuid7(), { tenantId: B });
      await admin.cronRun.create({
        data: { job: 'x', slot: new Date(), status: 'ENQUEUED', startedAt: new Date() },
      });
      const seen = await tenantDb.run({ tenantId: A, userId: null, role: 'OWNER' }, async (tx) => ({
        jobs: (await tx.jobOutbox.findMany()).map((j) => j.tenantId),
        runs: await tx.cronRun.count(),
      }));
      expect(seen).toEqual({ jobs: [A], runs: 0 });
      expect(await tenantDb.run(SYSTEM_DB, (tx) => tx.jobOutbox.count())).toBe(2);
      const forged = tenantDb.run(tenantJobDb(A), (tx) =>
        outbox.enqueue(tx, 'kpi-refresh', { tenantId: B, batchId: uuid7() }, { jobId: 'kpi:forged' }),
      );
      await expect(forged).rejects.toThrow(/row-level security/);
    });

    it('lets the system delete unfinished uploads only, never a stored file', async () => {
      const user = await insertRow(admin, 'app_user', { id: uuid7(), mobile: '+8801710000001' });
      const file = (over: object) =>
        insertRow(admin, 'media', {
          id: uuid7(),
          tenant_id: A,
          purpose: 'MORTALITY',
          mime: 'image/jpeg',
          size_bytes: 1,
          sha256: 'a'.repeat(64),
          uploaded_by: user,
          ...over,
        });
      const stored = await file({ status: 'READY', storage_key: 'k' });
      const rejected = await file({ status: 'REJECTED' });
      await file({});
      await tenantDb.run(SYSTEM_DB, (tx) => tx.media.deleteMany());
      const left = (await admin.media.findMany()).map((m) => m.id);
      expect(left.sort()).toEqual([stored, rejected].sort());
      await admin.media.deleteMany();
    });
  });

  describe('worker', () => {
    it('runs a job once and forgets it, with ids only in Redis', async () => {
      const ran: string[] = [];
      const batch = uuid7();
      worker((id) => void ran.push(id));
      await request(batch);
      await until('done', gone(batch));
      await pause(400); // longer than a recheck
      expect(ran).toEqual([batch]);
    });

    it('waits for the time of the job', async () => {
      const ran: string[] = [];
      const [now, later] = [uuid7(), uuid7()];
      worker((id) => void ran.push(id));
      await request(later, { delayMs: 60_000 });
      await request(now);
      await until('done', gone(now));
      await pause(200);
      expect(ran).toEqual([now]);
      expect((await rowOf(later))?.sentAt).toBeNull();
    });

    it('does not run before a transaction that asked for the same work has committed', async () => {
      const batch = uuid7();
      let committed = false;
      const states: boolean[] = [];
      await request(batch, { delayMs: 200 });
      let release = (): void => undefined;
      const held = new Promise<void>((r) => (release = r));
      const second = tenantDb.run(tenantJobDb(A), async (tx) => {
        await outbox.enqueue(tx, 'kpi-refresh', { tenantId: A, batchId: batch }, { jobId: `kpi:${batch}` });
        await held;
        committed = true;
      });
      worker(() => void states.push(committed));
      await pause(600);
      expect(states).toEqual([]);
      release();
      await second;
      await until('done', gone(batch));
      expect(states).toEqual([true]);
    });

    it('tries a failed job again', async () => {
      const batch = uuid7();
      let tries = 0;
      worker(() => {
        tries += 1;
        if (tries < 3) throw new Error('not yet');
      });
      await request(batch);
      await until('done', gone(batch));
      expect(tries).toBe(3);
    });

    it('keeps a job that failed for good, without the text of the error, and runs the next one', async () => {
      const [bad, good] = [uuid7(), uuid7()];
      let tries = 0;
      worker((id) => {
        if (id !== bad) return;
        tries += 1;
        throw new TypeError('01712345678 owes 5000');
      });
      await request(bad);
      await request(good);
      await until('failed', async () => (await rowOf(bad))?.error === 'TypeError');
      await until('done', gone(good));
      expect(tries).toBe(3);
      expect((await rowOf(bad))?.failedAt).toBeInstanceOf(Date);
      await pause(400);
      expect(tries).toBe(3);
      // The same work can be asked for again.
      await request(bad);
      await until(
        'failed again',
        async () => (await admin.jobOutbox.count({ where: { failedAt: { not: null } } })) === 2,
      );
    });

    it('sends each job once when two workers run', async () => {
      const ran: string[] = [];
      const batches = Array.from({ length: 150 }, () => uuid7());
      const { prefix } = worker((id) => void ran.push(id));
      worker((id) => void ran.push(id), { prefix });
      await Promise.all(batches.map((id) => request(id)));
      await until('all done', async () => (await admin.jobOutbox.count()) === 0);
      expect([...ran].sort()).toEqual([...batches].sort());
    });
  });

  describe('when Redis fails', () => {
    it('queues a job again that Redis has lost', async () => {
      const batch = uuid7();
      const ran: string[] = [];
      await request(batch);
      // Sent before, but this Redis has never heard of it.
      await admin.jobOutbox.updateMany({ data: { sentAt: new Date() } });
      worker((id) => void ran.push(id));
      await until('done', gone(batch));
      expect(ran).toEqual([batch]);
    });

    it('closes a job whose failure could not be written down', async () => {
      const batch = uuid7();
      const { prefix } = worker(() => {
        throw new Error('no');
      });
      await request(batch);
      await until('failed', async () => (await rowOf(batch))?.failedAt instanceof Date);
      await admin.jobOutbox.updateMany({ data: { failedAt: null, error: null } });
      await until('found by the recheck', async () => (await rowOf(batch))?.error === 'Unknown');
      expect(prefix).toMatch(/^test-/);
    });

    it('starts without Redis, survives an outage, and loses nothing', async () => {
      const proxy = new RedisProxy();
      await proxy.up();
      await proxy.down();
      const ran: string[] = [];
      worker((id) => void ran.push(id), { redisUrl: testRedisUrl(proxy.port) });
      cleanUp.push(() => proxy.down());
      const [first, during, after] = [uuid7(), uuid7(), uuid7()];
      await request(first);
      await pause(300);
      expect((await rowOf(first))?.sentAt).toBeNull();

      await proxy.up();
      await until('first', gone(first));
      await proxy.down();
      await request(during);
      await pause(300);
      expect(await rowOf(during)).not.toBeNull();
      await proxy.up();
      await until('during', gone(during));
      await request(after);
      await until('after', gone(after));
      expect(ran).toEqual([first, during, after]);
    });

    it.each([0, 800, 2_500])('stops in time %i ms after Redis went away', async (ms) => {
      const proxy = new RedisProxy();
      await proxy.up();
      const { runner } = worker(() => undefined, { redisUrl: testRedisUrl(proxy.port) });
      const batch = uuid7();
      await request(batch);
      await until('done', gone(batch));
      await proxy.down();
      await pause(ms);
      const start = performance.now();
      await runner.onModuleDestroy();
      expect(performance.now() - start).toBeLessThan(16_000);
      // Nothing keeps trying to connect, or the process would never end.
      const before = proxy.connections;
      await proxy.up();
      cleanUp.push(() => proxy.down());
      await pause(3_000);
      expect(proxy.connections).toBe(before);
    });

    it('leaves no connection open when it is stopped while it starts', async () => {
      const proxy = new RedisProxy();
      await proxy.up();
      cleanUp.push(() => proxy.down());
      for (let ms = 0; ms <= 150; ms += 10) {
        const { runner } = worker(() => undefined, { redisUrl: testRedisUrl(proxy.port) });
        await pause(ms);
        await runner.onModuleDestroy();
      }
      expect(proxy.connections).toBeGreaterThan(0);
      await until('all closed', () => proxy.open === 0, 3_000);
    });

    it('finishes the running job before it stops', async () => {
      const batch = uuid7();
      let started = false;
      let ended = false;
      const { runner } = worker(async () => {
        started = true;
        await pause(500);
        ended = true;
      });
      await request(batch);
      await until('started', () => started);
      await runner.onModuleDestroy();
      expect(ended).toBe(true);
      expect(await rowOf(batch)).toBeNull();
    });

    it('keeps little in Redis', async () => {
      const { prefix } = worker(() => undefined);
      await Promise.all(Array.from({ length: 130 }, () => request(uuid7())));
      await until('all done', async () => (await admin.jobOutbox.count()) === 0);
      const url = new URL(testRedisUrl());
      const queue = new Queue('kpi-refresh', {
        connection: { host: url.hostname, port: Number(url.port || 6379), db: 15 },
        prefix,
      });
      try {
        await until('counted', async () => (await queue.getActiveCount()) === 0);
        expect(await queue.getCompletedCount()).toBeLessThanOrEqual(100);
      } finally {
        await queue.close();
      }
    });
  });

  describe('cron', () => {
    const CLEANUP: CronDefinition = {
      job: 'cleanup',
      cron: '30 3 * * *',
      queue: 'cleanup',
      payload: () => ({}),
    };
    /** 03:31 in Dhaka on the 30th. */
    const NIGHT = '2026-12-29T21:31:00Z';
    const runner = (clock: FixedClock, definitions: CronDefinition[] = [CLEANUP]): CronRunner =>
      new CronRunner(
        tenantDb,
        new CronRunRepository(),
        new OutboxService(repository, clock),
        definitions,
        clock,
      );

    it('takes a slot once, also when two ticks come together', async () => {
      const clock = new FixedClock(NIGHT);
      const ticks = await Promise.all([1, 2, 3].map(() => runner(clock).tick()));
      const slot = '2026-12-29T21:30:00.000Z';
      expect(ticks.flat()).toEqual([{ job: 'cleanup', slot, status: 'ENQUEUED' }]);
      expect(await admin.jobOutbox.findMany()).toMatchObject([
        { queue: 'cleanup', jobId: `cron:cleanup:${slot}`, tenantId: null, cronJob: 'cleanup' },
      ]);
      clock.advance(23 * 60 * 60 * 1000);
      expect(await runner(clock).tick()).toEqual([]);
    });

    it('catches up only the latest of several missed slots', async () => {
      const clock = new FixedClock(NIGHT);
      await runner(clock).tick();
      clock.advance(5 * 24 * 60 * 60 * 1000 + 60_000);
      expect((await runner(clock).tick()).map((t) => t.slot)).toEqual(['2027-01-03T21:30:00.000Z']);
      expect(await admin.cronRun.count()).toBe(2);
    });

    it('skips a slot that came too late for its time of day', async () => {
      const evening: CronDefinition = {
        ...CLEANUP,
        job: 'digest',
        cron: '0 21 * * *',
        maxLatenessMs: 10_800_000,
      };
      // 21:00 in Dhaka is 15:00 UTC.
      expect(await runner(new FixedClock('2026-12-29T18:00:00Z'), [evening]).tick()).toMatchObject([
        { status: 'ENQUEUED' },
      ]);
      expect(await runner(new FixedClock('2026-12-30T18:00:01Z'), [evening]).tick()).toMatchObject([
        { status: 'SKIPPED' },
      ]);
      expect(await admin.jobOutbox.count()).toBe(1);
    });

    it('notes on the slot whether its job succeeded', async () => {
      const at = new Date(NIGHT);
      await runner(new FixedClock(NIGHT), [CLEANUP, { ...CLEANUP, job: 'other' }]).tick();
      const jobs = await admin.jobOutbox.findMany({ orderBy: { cronJob: 'asc' } });
      await tenantDb.run(SYSTEM_DB, (tx) => repository.finish(tx, jobs[0]?.id ?? '', at));
      await tenantDb.run(SYSTEM_DB, async (tx) => {
        await repository.markSent(tx, [jobs[1]?.id ?? ''], at);
        await repository.fail(tx, jobs[1]?.id ?? '', 'TypeError', at);
      });
      expect(await admin.cronRun.findMany({ orderBy: { job: 'asc' } })).toMatchObject([
        { job: 'cleanup', status: 'DONE', finishedAt: at, error: null },
        { job: 'other', status: 'FAILED', finishedAt: at, error: 'TypeError' },
      ]);
    });

    it('forgets old slots but never the latest of a job', async () => {
      const slot = (day: string) => new Date(`2026-${day}T00:00:00Z`);
      const run = { status: 'DONE', startedAt: slot('12-01'), finishedAt: slot('12-01') };
      await admin.cronRun.createMany({
        data: [
          { job: 'daily', slot: slot('11-01'), ...run },
          { job: 'daily', slot: slot('12-20'), ...run },
          { job: 'monthly', slot: slot('10-01'), ...run },
          { job: 'monthly', slot: slot('11-01'), ...run },
        ],
      });
      const n = await tenantDb.run(SYSTEM_DB, (tx) => new CronRunRepository().deleteOld(tx, slot('11-30')));
      expect(n).toBe(2);
      const left = await admin.cronRun.findMany({ orderBy: { job: 'asc' } });
      expect(left.map((r) => [r.job, r.slot])).toEqual([
        ['daily', slot('12-20')],
        ['monthly', slot('11-01')],
      ]);
    });
  });
});
