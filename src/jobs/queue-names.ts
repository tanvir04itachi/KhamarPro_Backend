/**
 * The queues and what their jobs carry: ids only, because Redis is small and not durable
 * (BackgroundJobsAndIntegrations §1). A step that needs a queue adds it here and registers its processor.
 */
export interface JobPayloads {
  'kpi-refresh': { readonly tenantId: string; readonly batchId: string };
  cleanup: Record<string, never>;
}

export type QueueName = keyof JobPayloads;

/** Jobs of a queue that run at once, per worker process: at most 2 while everything is one process. */
export const QUEUE_CONCURRENCY: Readonly<Record<QueueName, number>> = {
  'kpi-refresh': 2,
  cleanup: 1,
};
