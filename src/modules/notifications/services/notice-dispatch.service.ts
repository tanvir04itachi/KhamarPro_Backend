import { Inject, Injectable } from '@nestjs/common';
import { type NotificationChannel } from '@prisma/client';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { tenantJobDb, TenantPrismaService } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { type NoticeReason } from '../../../jobs/queue-names';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type AlertNotice, AlertNoticeService } from '../../alerts';
import { AccountsService, type DirectoryEntry, MemberDirectoryService } from '../../identity';
import { channelsFor, isRecipient } from '../domain/delivery.policy';
import { EVERYTHING, type Preferences, wants } from '../domain/preferences';
import { quietUntil } from '../domain/quiet-hours';
import { type NewNotification, NotificationsRepository } from '../repositories/notifications.repository';
import { PreferencesRepository } from '../repositories/preferences.repository';

interface Audience {
  readonly alert: AlertNotice;
  readonly people: readonly DirectoryEntry[];
  readonly preferences: ReadonlyMap<string, Preferences>;
}

/** Who is told about an alert, and how (BackgroundJobsAndIntegrations §4). */
@Injectable()
export class NoticeDispatchService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly outbox: OutboxService,
    private readonly alerts: AlertNoticeService,
    private readonly directory: MemberDirectoryService,
    private readonly accounts: AccountsService,
    private readonly notifications: NotificationsRepository,
    private readonly preferences: PreferencesRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Makes one notification per person and channel, and a job for each that is sent. Safe to repeat. */
  async dispatch(tenantId: string, alertId: string, reason: NoticeReason): Promise<void> {
    const now = this.clock.now();
    const audience = await this.audience(tenantId, alertId, reason, now);
    if (!audience) return;
    const { alert, people, preferences } = audience;
    const devices = await this.accounts.pushDevices(people.map((p) => p.userId));
    const { farm, unit, batch, figures } = alert;

    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      const make = (userId: string, channel: NotificationChannel): NewNotification => ({
        id: uuid7(now.getTime()),
        tenantId,
        userId,
        alertId,
        reason,
        channel,
        status: channel === 'IN_APP' ? 'SENT' : 'QUEUED',
        params: { farm, unit, batch, figures },
        sentAt: channel === 'IN_APP' ? now : null,
        createdAt: now,
      });
      const planned = people.map((person) => {
        const wanted = wants(preferences.get(person.userId) ?? EVERYTHING, alert.type);
        const seen = devices.filter((d) => d.userId === person.userId).map((d) => d.lastSeenAt);
        const channels = channelsFor(alert, wanted, seen, this.config.env.SMS_ALERTS_ENABLED, now);
        const quiet = alert.severity === 'CRITICAL' ? null : quietUntil(person.quietHours, now);
        return {
          delayMs: quiet ? quiet.getTime() - now.getTime() : 0,
          rows: [make(person.userId, 'IN_APP'), ...channels.map((c) => make(person.userId, c))],
        };
      });
      const added = await this.notifications.add(
        tx,
        planned.flatMap((p) => p.rows),
      );
      for (const { delayMs, rows } of planned) {
        for (const { id, channel } of rows) {
          if (channel === 'IN_APP' || !added.has(id)) continue;
          const queue = channel === 'PUSH' ? 'notify-push' : 'notify-sms';
          const jobId = `notify:${id}`;
          await this.outbox.enqueue(tx, queue, { tenantId, notificationId: id }, { jobId, delayMs });
        }
      }
    });
  }

  /** Null: nobody needs to hear of it (any more). */
  private async audience(
    tenantId: string,
    alertId: string,
    reason: NoticeReason,
    now: Date,
  ): Promise<Audience | null> {
    return this.db.run(tenantJobDb(tenantId), async (tx) => {
      const alert = await this.alerts.find(tx, tenantId, alertId);
      if (!alert || alert.status === 'RESOLVED') return null;
      const members = await this.directory.of(tx, tenantId, now);
      const people = members.filter((m) => isRecipient(m, alert, reason));
      if (people.length === 0) return null;
      const ids = people.map((p) => p.userId);
      return { alert, people, preferences: await this.preferences.of(tx, tenantId, ids) };
    });
  }
}
