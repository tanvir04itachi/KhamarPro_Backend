import { Injectable } from '@nestjs/common';

import { sameContent, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { uuid7 } from '../../../shared/ids/uuid7';
import { type Threshold } from '../../alert-thresholds';
import { isNews, statusAt } from '../domain/alert.rules';
import { type Signal } from '../domain/evaluators';
import { type AlertRow, AlertsRepository } from '../repositories/alerts.repository';
import { AlertEscalationService } from './alert-escalation.service';

const HOUR_MS = 60 * 60 * 1000;

/** The batch, or the farm as a whole, an alert is about. */
export interface Subject {
  readonly tenantId: string;
  readonly farmId: string;
  readonly batchId: string | null;
}

export interface RaiseOptions {
  readonly now: Date;
  /** False: this check may only end an alert or bring it up to date. */
  readonly mayRaise: boolean;
  /** Whether news within the window joins an alert nobody has seen yet instead of making another one. */
  readonly grouped: boolean;
}

/**
 * Turns what an evaluator found into alerts (BackgroundJobsAndIntegrations §3). At most one alert of a type
 * is unresolved for a batch or farm. The caller holds the lock of the subject.
 */
@Injectable()
export class AlertRaiserService {
  constructor(
    private readonly alerts: AlertsRepository,
    private readonly outbox: OutboxService,
    private readonly escalation: AlertEscalationService,
  ) {}

  async settle(
    tx: TxClient,
    subject: Subject,
    threshold: Threshold,
    signal: Signal | null,
    open: AlertRow | undefined,
    { now, mayRaise, grouped }: RaiseOptions,
  ): Promise<void> {
    if (!signal) {
      if (open) await this.alerts.end(tx, open.id, 'CLEARED', now);
      return;
    }
    const { type, severity } = threshold;
    const figures = {
      severity,
      params: signal.params,
      threshold: { level: threshold.level, params: threshold.params },
    };
    if (open && (!mayRaise || !isNews(signal.occasion, open.occasion))) {
      await this.refresh(tx, open, { ...figures, occasion: open.occasion });
      return;
    }
    const dedupeKey = `${type}:${subject.batchId ?? subject.farmId}`;
    const windowMs = threshold.dedupeHours * HOUR_MS;
    if (!open) {
      if (!mayRaise) return;
      if (await this.isSettled(tx, subject.tenantId, dedupeKey, signal, now.getTime() - windowMs)) return;
    } else if (
      grouped &&
      statusAt(open, now) === 'OPEN' &&
      now.getTime() - open.firstSeenAt.getTime() < windowMs
    ) {
      await this.refresh(tx, open, { ...figures, occasion: signal.occasion });
      return;
    } else {
      await this.alerts.end(tx, open.id, 'SUPERSEDED', now);
    }
    const id = uuid7(now.getTime());
    await this.alerts.create(tx, {
      ...subject,
      ...figures,
      id,
      type,
      dedupeKey,
      occasion: signal.occasion,
      checklist: threshold.checklist.map((item) => ({ ...item, done: false, doneBy: null, doneAt: null })),
      suggestions: threshold.suggestions,
      now,
    });
    const { tenantId } = subject;
    const reason = 'RAISED';
    const jobId = `alert:notify:${id}:${reason}`;
    await this.outbox.enqueue(tx, 'notify-alert', { tenantId, alertId: id, reason }, { jobId });
    if (severity === 'CRITICAL') await this.escalation.watch(tx, tenantId, id, now);
  }

  /** Whether a person has already closed exactly this; a state without an occasion comes back later. */
  private async isSettled(
    tx: TxClient,
    tenantId: string,
    dedupeKey: string,
    { occasion }: Signal,
    quietSince: number,
  ): Promise<boolean> {
    const closed = await this.alerts.closedByPeople(tx, tenantId, dedupeKey);
    if (occasion === null) return closed.some((a) => a.resolvedAt && a.resolvedAt.getTime() > quietSince);
    const known = closed.flatMap((a) => (a.occasion === null ? [] : [a.occasion])).join(',');
    return !isNews(occasion, known);
  }

  /** Writes only what differs, so that the devices do not get the same row twice. */
  private async refresh(
    tx: TxClient,
    open: AlertRow,
    wanted: Parameters<AlertsRepository['refresh']>[2],
  ): Promise<void> {
    const { occasion, severity, params, threshold } = open;
    if (sameContent({ occasion, severity, params, threshold }, wanted)) return;
    await this.alerts.refresh(tx, open.id, wanted);
  }
}
