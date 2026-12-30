import { setTimeout as sleep } from 'node:timers/promises';

import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { type Job, type JobsOptions, Queue, Worker } from 'bullmq';
import { type Redis } from 'ioredis';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { QUEUE_CONCURRENCY, type QueueName } from '../../jobs/queue-names';
import { CLOCK, type Clock } from '../../shared/time/clock';
import { SYSTEM_DB, TenantPrismaService } from '../prisma';
import { onceAMinute, redisClient, type RedisClientOptions, withTimeout } from '../redis/redis.service';
import { JobRegistry } from './job-registry.service';
import { type OutboxJob, OutboxRepository, UNKNOWN_ERROR } from './outbox.repository';

export interface QueueSettings {
  /** Of every key in Redis. */
  readonly prefix: string;
  readonly pollMs: number;
  /** How often jobs that were sent are compared with Redis, besides after every reconnect. */
  readonly recheckMs: number;
  readonly attempts: number;
  readonly backoffMs: number;
}

export const QUEUE_SETTINGS = Symbol('QUEUE_SETTINGS');
/** BackgroundJobsAndIntegrations §1. */
export const DEFAULT_QUEUE_SETTINGS: QueueSettings = {
  prefix: 'khamarpro',
  pollMs: 1_000,
  recheckMs: 60_000,
  attempts: 5,
  backoffMs: 10_000,
};

const PAGE = 100;
const REDIS_TIMEOUT_MS = 5_000;
const CLOSE_TIMEOUT_MS = 10_000;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/** Name or code only: the message of a database error can hold the data of a farm. */
export function errorLabel(error: unknown): string {
  if (!(error instanceof Error)) return 'Error';
  const code = (error as { code?: unknown }).code;
  return (typeof code === 'string' ? `${error.name} ${code}` : error.name).slice(0, 100);
}

/**
 * The worker role: hands the jobs of the outbox to BullMQ and runs them.
 *
 * Redis may be down or lose everything. A job is therefore marked as sent only once Redis has it, its row
 * is deleted only once it is done, and rows that Redis knows nothing about are handed over again.
 */
@Injectable()
export class WorkerRunner implements OnModuleDestroy {
  private readonly logger = new Logger(WorkerRunner.name);
  private readonly stopping = new AbortController();
  private readonly queues = new Map<QueueName, Queue>();
  private readonly workers: Worker[] = [];
  private readonly clients: Redis[] = [];
  private loop: Promise<void> | null = null;
  /** Set when Redis (re)connects: it may have come back empty. */
  private recheck = true;

  private readonly logTrouble = onceAMinute((error) =>
    this.logger.warn({ err: errorLabel(error) }, 'Background jobs are waiting; retrying'),
  );

  constructor(
    private readonly db: TenantPrismaService,
    private readonly outbox: OutboxRepository,
    private readonly registry: JobRegistry,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(QUEUE_SETTINGS) private readonly settings: QueueSettings,
  ) {}

  /** Returns at once; without Redis the jobs wait in the outbox until it is there. */
  start(): void {
    if (this.loop) return;
    const producer = this.client({ enableOfflineQueue: false, maxRetriesPerRequest: 1 });
    producer.on('ready', () => (this.recheck = true));
    this.loop = this.run(producer);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    await this.loop;
    // Running jobs may end; what does not is taken up again after the restart.
    await Promise.all(
      this.workers.map((w) =>
        withTimeout(w.close(), CLOSE_TIMEOUT_MS, 'Worker did not stop').catch(this.logTrouble),
      ),
    );
    await Promise.all(
      [...this.queues.values()].map((q) =>
        withTimeout(q.close(), REDIS_TIMEOUT_MS, 'Queue did not close').catch(this.logTrouble),
      ),
    );
    for (const c of this.clients) c.disconnect();
  }

  private async run(producer: Redis): Promise<void> {
    let nextRecheck = 0;
    while (!this.stopping.signal.aborted) {
      try {
        if (producer.status === 'ready') {
          if (this.workers.length === 0) this.open(producer);
          const now = performance.now();
          if (this.recheck || now >= nextRecheck) {
            this.recheck = false;
            nextRecheck = now + this.settings.recheckMs;
            try {
              await this.redrive();
            } catch (error) {
              this.recheck = true;
              throw error;
            }
          }
          while (!this.stopping.signal.aborted && (await this.relay()) === PAGE);
        }
      } catch (error) {
        this.logTrouble(error);
      }
      await sleep(this.settings.pollMs, undefined, { signal: this.stopping.signal }).catch(() => undefined);
    }
  }

  /** Hands over the jobs that are due; returns how many. */
  private async relay(): Promise<number> {
    return this.db.run(SYSTEM_DB, async (tx) => {
      const jobs = await this.outbox.lockDue(tx, [...this.queues.keys()], this.clock.now(), PAGE);
      if (jobs.length === 0) return 0;
      await this.send(jobs);
      await this.outbox.markSent(
        tx,
        jobs.map((j) => j.id),
        this.clock.now(),
      );
      return jobs.length;
    });
  }

  /** Hands over again what Redis has lost, and closes what ended while the database was away. */
  private async redrive(): Promise<void> {
    let after = FIRST_ID;
    for (let full = true; full && !this.stopping.signal.aborted;) {
      full = await this.db.run(SYSTEM_DB, async (tx) => {
        const jobs = await this.outbox.lockRunning(tx, [...this.queues.keys()], after, PAGE);
        const lost: OutboxJob[] = [];
        for (const job of jobs) {
          const state = await this.inTime(this.queue(job.queue).getJobState(job.id));
          if (state === 'unknown') lost.push(job);
          else if (state === 'completed') await this.outbox.finish(tx, job.id, this.clock.now());
          else if (state === 'failed') await this.outbox.fail(tx, job.id, UNKNOWN_ERROR, this.clock.now());
        }
        if (lost.length > 0) {
          await this.send(lost);
          this.logger.warn({ jobs: lost.length }, 'Jobs that Redis had lost were queued again');
        }
        after = jobs.at(-1)?.id ?? after;
        return jobs.length === PAGE;
      });
    }
  }

  /** BullMQ ignores a job whose id it already has, so sending one twice is safe. */
  private async send(jobs: readonly OutboxJob[]): Promise<void> {
    for (const name of new Set(jobs.map((j) => j.queue))) {
      const bulk = jobs
        .filter((j) => j.queue === name)
        .map((j) => ({ name, data: j.payload, opts: { jobId: j.id } }));
      await this.inTime(this.queue(name).addBulk(bulk));
    }
  }

  private async process(name: QueueName, job: Job): Promise<void> {
    await this.registry.run(name, job.data);
    // Part of the job: when this fails, the job is tried again.
    await this.db.run(SYSTEM_DB, (tx) => this.outbox.finish(tx, String(job.id), this.clock.now()));
  }

  private async failed(name: QueueName, job: Job | undefined, error: Error): Promise<void> {
    const last = job?.finishedOn !== undefined;
    const about = { queue: name, jobId: job?.id, attempt: job?.attemptsMade, err: errorLabel(error) };
    if (!last) {
      this.logger.warn(about, 'Job failed; it is tried again');
      return;
    }
    this.logger.error(about, 'Job failed for good');
    // If this does not succeed, the next recheck finds the job failed in Redis.
    await this.db.run(SYSTEM_DB, (tx) =>
      this.outbox.fail(tx, String(job?.id), errorLabel(error), this.clock.now()),
    );
  }

  private open(producer: Redis): void {
    const { prefix, attempts, backoffMs } = this.settings;
    // Low retention: Redis is small. The outbox keeps what failed.
    const defaultJobOptions: JobsOptions = {
      attempts,
      backoff: { type: 'exponential', delay: backoffMs },
      removeOnComplete: 100,
      removeOnFail: 500,
    };
    // Commands of a worker wait for the connection instead of failing.
    const connection = this.client({ maxRetriesPerRequest: null });
    for (const name of this.registry.queues()) {
      const queue = new Queue(name, { connection: producer, prefix, defaultJobOptions });
      queue.on('error', this.logTrouble);
      this.queues.set(name, queue);
      const worker = new Worker(name, (job) => this.process(name, job), {
        connection,
        prefix,
        concurrency: QUEUE_CONCURRENCY[name],
      });
      worker.on('error', this.logTrouble);
      worker.on('failed', (job, error) => void this.failed(name, job, error).catch(this.logTrouble));
      this.workers.push(worker);
    }
    this.logger.log({ queues: [...this.queues.keys()] }, 'Worker connected');
  }

  private queue(name: string): Queue {
    const queue = this.queues.get(name as QueueName);
    if (!queue) throw new Error(`No queue ${name}`);
    return queue;
  }

  private inTime<T>(command: Promise<T>): Promise<T> {
    return withTimeout(command, REDIS_TIMEOUT_MS, 'Redis did not answer');
  }

  private client(options: RedisClientOptions): Redis {
    const client = redisClient(this.config.redisUrl, this.logger, options);
    this.clients.push(client);
    client.connect().catch(() => {
      // Logged by redisClient, which keeps trying.
    });
    return client;
  }
}
