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
  /** Somebody wanted to sell from the batch on a day within a withdrawal period. */
  | {
      readonly kind: 'SALE_BLOCKED';
      readonly tenantId: string;
      readonly batchId: string;
      readonly saleDate: string;
    }
  | { readonly kind: 'STOCK'; readonly tenantId: string; readonly farmId: string }
  | { readonly kind: 'ESCALATE'; readonly tenantId: string; readonly alertId: string };

/** Shares common costs between the batches again (FR-FIN-02). */
export type ExpenseAllocationJob =
  | { readonly kind: 'ALL_TENANTS'; readonly slot: string }
  | { readonly kind: 'TENANT'; readonly tenantId: string; readonly slot: string }
  | { readonly kind: 'BATCH'; readonly tenantId: string; readonly batchId: string }
  | { readonly kind: 'OUTAGE'; readonly tenantId: string; readonly outageId: string };

/** Why people are told about an alert: it is new, or nobody has reacted to it. */
export type NoticeReason = 'RAISED' | 'ESCALATED';

interface NotificationJob {
  readonly tenantId: string;
  readonly notificationId: string;
}

export interface JobPayloads {
  'alert-eval': AlertJob;
  'kpi-refresh': { readonly tenantId: string; readonly batchId: string };
  'expense-allocation': ExpenseAllocationJob;
  /** Finds out who is told about an alert, and how. */
  'notify-alert': { readonly tenantId: string; readonly alertId: string; readonly reason: NoticeReason };
  'notify-push': NotificationJob;
  'notify-sms': NotificationJob;
  /** A farm signed up: its owner answers the dealers that invited the number before. */
  'dealer-invites': { readonly tenantId: string };
  cleanup: Record<string, never>;
}

export type QueueName = keyof JobPayloads;

/** Jobs of a queue that run at once, per worker process: at most 2 while everything is one process. */
export const QUEUE_CONCURRENCY: Readonly<Record<QueueName, number>> = {
  'alert-eval': 2,
  'kpi-refresh': 2,
  'expense-allocation': 1,
  'notify-alert': 2,
  'notify-push': 2,
  'notify-sms': 2,
  'dealer-invites': 1,
  cleanup: 1,
};
