import { type QueueName } from './queue-names';

const HOUR_MS = 60 * 60 * 1000;
/** Jobs that promise a time of day (reminders, digests) use this: rather not at all than at night. */
export const TIME_OF_DAY_LATENESS_MS = 3 * HOUR_MS;

export interface CronDefinition {
  /** Key in cron_run; never rename it. */
  readonly job: string;
  /** Five fields, read in Asia/Dhaka. */
  readonly cron: string;
  /** The jobs of the platform have no payload: they find their own work. */
  readonly queue: Extract<QueueName, 'cleanup'>;
  /** A slot later than this is skipped; without it a missed slot runs once, however late. */
  readonly maxLatenessMs?: number;
}

/** The schedule (BackgroundJobsAndIntegrations §2). Each step adds the jobs it builds. */
export const CRONS: readonly CronDefinition[] = [{ job: 'cleanup', cron: '30 3 * * *', queue: 'cleanup' }];
