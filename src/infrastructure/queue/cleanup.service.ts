import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { CLOCK, type Clock } from '../../shared/time/clock';
import { CronRunRepository } from '../cron/cron-run.repository';
import { SYSTEM_DB, TenantPrismaService } from '../prisma';
import { JobRegistry } from './job-registry.service';
import { OutboxRepository } from './outbox.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Rows deleted in one transaction, so that a large backlog holds no lock for long. */
export const CLEANUP_BATCH = 5_000;

export const daysBefore = (now: Date, days: number): Date => new Date(now.getTime() - days * DAY_MS);

/** Deletes what is out of date at `now` and returns how many; safe to repeat. */
export type CleanupTask = (now: Date) => Promise<number>;

/** The nightly `cleanup` job. Every module registers the task for its own tables (onModuleInit). */
@Injectable()
export class CleanupService implements OnModuleInit {
  private readonly logger = new Logger(CleanupService.name);
  private readonly tasks = new Map<string, CleanupTask>();

  constructor(
    private readonly db: TenantPrismaService,
    private readonly jobs: JobRegistry,
    private readonly outbox: OutboxRepository,
    private readonly cronRuns: CronRunRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.jobs.register('cleanup', () => this.run());
    this.register('job_outbox', (now) =>
      this.db.run(SYSTEM_DB, (tx) => this.outbox.deleteFailed(tx, daysBefore(now, 30))),
    );
    this.register('cron_run', (now) =>
      this.db.run(SYSTEM_DB, (tx) => this.cronRuns.deleteOld(tx, daysBefore(now, 30))),
    );
  }

  register(kind: string, task: CleanupTask): void {
    if (this.tasks.has(kind)) throw new Error(`Two cleanup tasks for ${kind}`);
    this.tasks.set(kind, task);
  }

  /** One failing task does not stop the others; the job then fails and is tried again. */
  async run(): Promise<void> {
    const now = this.clock.now();
    const deleted: Record<string, number> = {};
    const errors: unknown[] = [];
    for (const [kind, task] of this.tasks) {
      try {
        deleted[kind] = await task(now);
      } catch (error) {
        errors.push(error);
        this.logger.warn({ kind, err: error instanceof Error ? error.name : 'Error' }, 'Cleanup task failed');
      }
    }
    this.logger.log({ deleted }, 'Cleanup done');
    if (errors.length > 0) throw errors[0];
  }
}

/** Repeats a limited delete until nothing is left. */
export async function deleteAll(deleteSome: (limit: number) => Promise<number>): Promise<number> {
  let total = 0;
  for (let n = CLEANUP_BATCH; n === CLEANUP_BATCH; total += n) n = await deleteSome(CLEANUP_BATCH);
  return total;
}
