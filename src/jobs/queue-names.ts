/**
 * The queues and what their jobs carry: ids only, because Redis is small and not durable
 * (BackgroundJobsAndIntegrations §1). A step that needs a queue adds it here and registers its processor.
 */
/** What a scheduled alert check looks at (BackgroundJobsAndIntegrations §2). */
export type AlertCheck = 'BATCHES' | 'STOCK' | 'MISSING_ENTRY';

/** `slot`: the time of the schedule, as ISO text; the job may run later. */
export type AlertJob =
  | { readonly kind: 'ALL_TENANTS'; readonly check: AlertCheck; readonly slot: string }
  | { readonly kind: 'TENANT'; readonly tenantId: string; readonly check: AlertCheck; readonly slot: string }
  | { readonly kind: 'BATCH'; readonly tenantId: string; readonly batchId: string }
  | { readonly kind: 'STOCK'; readonly tenantId: string; readonly farmId: string };

export interface JobPayloads {
  'alert-eval': AlertJob;
  'kpi-refresh': { readonly tenantId: string; readonly batchId: string };
  cleanup: Record<string, never>;
}

export type QueueName = keyof JobPayloads;

/** Jobs of a queue that run at once, per worker process: at most 2 while everything is one process. */
export const QUEUE_CONCURRENCY: Readonly<Record<QueueName, number>> = {
  'alert-eval': 2,
  'kpi-refresh': 2,
  cleanup: 1,
};
