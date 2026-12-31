import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { CronExpressionParser } from 'cron-parser';

import { type CronDefinition } from '../../jobs/crons';
import { CLOCK, type Clock } from '../../shared/time/clock';
import { SYSTEM_DB, TenantPrismaService } from '../prisma';
import { OutboxService } from '../queue/outbox.service';
import { onceAMinute } from '../redis/redis.service';
import { CronRunRepository } from './cron-run.repository';

export const CRON_DEFINITIONS = Symbol('CRON_DEFINITIONS');
const TICK_MS = 60_000;

export interface CronTick {
  readonly job: string;
  readonly slot: string;
  readonly status: 'ENQUEUED' | 'SKIPPED';
}

/** The latest due time at or before `now`; the expression is read in Asia/Dhaka. */
export function latestSlot(cron: string, now: Date): Date {
  // `prev` is strictly before the given instant.
  const currentDate = new Date(now.getTime() + 1);
  return CronExpressionParser.parse(cron, { currentDate, tz: 'Asia/Dhaka' }).prev().toDate();
}

/**
 * Enqueues the scheduled jobs (BackgroundJobsAndIntegrations §2). A slot is taken in cron_run in the same
 * transaction as its job, so it runs once however many timers and external ticks there are. After a stop
 * only the latest missed slot of each job runs.
 */
@Injectable()
export class CronRunner implements OnModuleDestroy {
  private readonly logger = new Logger(CronRunner.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly logTrouble = onceAMinute((error) =>
    this.logger.warn({ err: error instanceof Error ? error.name : 'Error' }, 'Cron tick failed; retrying'),
  );

  constructor(
    private readonly db: TenantPrismaService,
    private readonly runs: CronRunRepository,
    private readonly outbox: OutboxService,
    @Inject(CRON_DEFINITIONS) private readonly definitions: readonly CronDefinition[],
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The in-process timer of the scheduler role. */
  start(): void {
    if (this.timer) return;
    const tick = (): void => {
      this.running ??= this.tick()
        .catch(this.logTrouble)
        .finally(() => (this.running = null));
    };
    tick();
    this.timer = setInterval(tick, TICK_MS);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Returns the slots this call took. */
  async tick(): Promise<CronTick[]> {
    const now = this.clock.now();
    const taken: CronTick[] = [];
    for (const d of this.definitions) {
      const slot = latestSlot(d.cron, now);
      const skip = d.maxLatenessMs !== undefined && now.getTime() - slot.getTime() > d.maxLatenessMs;
      const mine = await this.db.run(SYSTEM_DB, async (tx) => {
        if (!(await this.runs.take(tx, { job: d.job, slot, now, skip }))) return false;
        if (!skip) {
          const jobId = `cron:${d.job}:${slot.toISOString()}`;
          await this.outbox.enqueue(tx, d.queue, d.payload(slot), { jobId, cron: { job: d.job, slot } });
        }
        return true;
      });
      if (mine) {
        taken.push({ job: d.job, slot: slot.toISOString(), status: skip ? 'SKIPPED' : 'ENQUEUED' });
      }
    }
    if (taken.length > 0) this.logger.log({ taken }, 'Cron slots taken');
    return taken;
  }
}
