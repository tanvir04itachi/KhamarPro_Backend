import { Inject, Injectable } from '@nestjs/common';

import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { ESCALATE_AFTER_MS, shouldEscalate } from '../domain/escalation';
import { AlertsRepository } from '../repositories/alerts.repository';

/**
 * Critical alerts nobody reacts to (FR-ALT-05). Every start of the wait has a job of its own: a new alert
 * and each snooze. So a job that finds the alert snoozed can leave it to the job of that snooze.
 */
@Injectable()
export class AlertEscalationService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly outbox: OutboxService,
    private readonly alerts: AlertsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async watch(tx: TxClient, tenantId: string, alertId: string, since: Date): Promise<void> {
    const at = since.getTime() + ESCALATE_AFTER_MS;
    await this.outbox.enqueue(
      tx,
      'alert-eval',
      { kind: 'ESCALATE', tenantId, alertId },
      { jobId: `alert:escalate:${alertId}:${at}`, delayMs: Math.max(0, at - this.clock.now().getTime()) },
    );
  }

  async escalate(tenantId: string, alertId: string): Promise<void> {
    const now = this.clock.now();
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      await this.alerts.lock(tx, tenantId, alertId);
      const alert = await this.alerts.byId(tx, tenantId, alertId);
      if (!alert || !shouldEscalate(alert, now)) return;
      await this.alerts.update(tx, alertId, { escalatedAt: now });
      const reason = 'ESCALATED';
      const jobId = `alert:notify:${alertId}:${reason}`;
      await this.outbox.enqueue(tx, 'notify-alert', { tenantId, alertId, reason }, { jobId });
    });
  }
}
