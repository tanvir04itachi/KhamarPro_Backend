import { type AlertCheck, type JobPayloads } from './queue-names';

const HOUR_MS = 60 * 60 * 1000;
/** Jobs that promise a time of day (reminders, digests) use this: rather not at all than at night. */
export const TIME_OF_DAY_LATENESS_MS = 3 * HOUR_MS;

interface CronTime {
  /** Key in cron_run; never rename it. */
  readonly job: string;
  /** Five fields, read in Asia/Dhaka. */
  readonly cron: string;
  /** A slot later than this is skipped; without it a missed slot runs once, however late. */
  readonly maxLatenessMs?: number;
}

/** The jobs of the platform name no tenant: they find their own work. */
type CronJob<Q extends keyof JobPayloads> = CronTime & {
  readonly queue: Q;
  payload(slot: Date): JobPayloads[Q];
};
export type CronDefinition = CronJob<'cleanup'> | CronJob<'alert-eval'> | CronJob<'expense-allocation'>;

const alerts = (job: string, cron: string, check: AlertCheck): CronDefinition => ({
  job,
  cron,
  queue: 'alert-eval',
  payload: (slot) => ({ kind: 'ALL_TENANTS', check, slot: slot.toISOString() }),
});

/** The schedule (BackgroundJobsAndIntegrations §2). Each step adds the jobs it builds. */
export const CRONS: readonly CronDefinition[] = [
  { job: 'cleanup', cron: '30 3 * * *', queue: 'cleanup', payload: () => ({}) },
  {
    job: 'expense-allocation',
    cron: '0 4 * * *',
    queue: 'expense-allocation',
    payload: (slot) => ({ kind: 'ALL_TENANTS', slot: slot.toISOString() }),
  },
  alerts('alerts-batches', '0 7 * * *', 'BATCHES'),
  alerts('alerts-stock', '0 8 * * *', 'STOCK'),
  // The cutoff can be set per tenant, farm and batch, so every full hour looks for those that passed.
  { ...alerts('alerts-missing-entry', '0 * * * *', 'MISSING_ENTRY'), maxLatenessMs: TIME_OF_DAY_LATENESS_MS },
];
