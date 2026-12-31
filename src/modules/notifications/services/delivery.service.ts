import { Inject, Injectable, Logger } from '@nestjs/common';
import { smsSize } from '@khamarpro/shared';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { IntegrationError } from '../../../integrations/integration-error';
import { PUSH_PORT, type PushPort, TOKEN_GONE } from '../../../integrations/push';
import { SMS_PORT, type SmsPort } from '../../../integrations/sms';
import { dhakaDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { AlertNoticeService } from '../../alerts';
import { AccountsService, type DirectoryEntry, MemberDirectoryService } from '../../identity';
import { isRecipient } from '../domain/delivery.policy';
import { monthOf } from '../domain/month';
import { EVERYTHING, wants } from '../domain/preferences';
import { type Reader, smsText, textOf } from '../domain/templates';
import { type NotificationRow, NotificationsRepository } from '../repositories/notifications.repository';
import { PreferencesRepository } from '../repositories/preferences.repository';
import { SmsUsageRepository } from '../repositories/sms-usage.repository';

/** As many as the queue tries. */
const MAX_ATTEMPTS = 5;

interface Ready {
  readonly row: NotificationRow;
  readonly person: DirectoryEntry;
  readonly reader: Reader;
}

const failureOf = (error: unknown): IntegrationError =>
  error instanceof IntegrationError ? error : new IntegrationError('unknown', 'UNKNOWN', true);

/**
 * Sends one notification. It may have waited for the end of the quiet hours or for another try, so whether
 * the person should still get it is looked up again. If the process dies between sending and saving, it is
 * sent once more: an alert twice is better than none.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly db: TenantPrismaService,
    private readonly alerts: AlertNoticeService,
    private readonly directory: MemberDirectoryService,
    private readonly accounts: AccountsService,
    private readonly notifications: NotificationsRepository,
    private readonly preferences: PreferencesRepository,
    private readonly usage: SmsUsageRepository,
    @Inject(PUSH_PORT) private readonly push: PushPort,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async sendPush(tenantId: string, id: string): Promise<void> {
    const ready = await this.db.run(tenantJobDb(tenantId), (tx) => this.prepare(tx, tenantId, id));
    if (!ready) return;
    const { row, reader } = ready;
    const devices = await this.accounts.pushDevices([row.userId]);
    if (devices.length === 0) {
      await this.save(tenantId, (tx) => this.skip(tx, row, 'NO_DEVICE'));
      return;
    }
    const { title, body } = textOf(row.notice, reader);
    const { type, severity, farmId, batchId } = row.alert;
    const { reason } = row.notice;
    const { alertId } = row;
    const data = { tenantId, alertId, farmId, ...(batchId ? { batchId } : {}), type, severity, reason };
    const results = await Promise.all(
      devices.map(async ({ token }) => {
        try {
          const urgent = severity === 'CRITICAL';
          return await this.push.send({ token, title, body, data, urgent, collapseKey: alertId });
        } catch (error) {
          const failure = failureOf(error);
          if (failure.code === TOKEN_GONE) await this.accounts.forgetPushToken(token);
          return failure;
        }
      }),
    );
    const sent = results.find((r) => !(r instanceof IntegrationError));
    if (sent && !(sent instanceof IntegrationError)) {
      await this.sent(row, sent.providerId);
      return;
    }
    const failures = results.filter((r) => r instanceof IntegrationError);
    const failure = failures.find((f) => f.retryable) ?? failures[0];
    if (failure) await this.failed(row, failure);
  }

  async sendSms(tenantId: string, id: string): Promise<void> {
    const ready = await this.db.run(tenantJobDb(tenantId), async (tx) => {
      const found = await this.prepare(tx, tenantId, id);
      if (!found) return null;
      const text = smsText(found.row.notice, found.reader);
      return (await this.pay(tx, found.row, smsSize(text).segments)) ? { ...found, text } : null;
    });
    if (!ready) return;
    const { row, person, text } = ready;
    try {
      const { providerId } = await this.sms.send({ to: person.mobile, text, purpose: 'ALERT' });
      await this.sent(row, providerId);
    } catch (error) {
      await this.failed(row, failureOf(error));
    }
  }

  /** Null when there is nothing to send (any more). */
  private async prepare(tx: TxClient, tenantId: string, id: string): Promise<Ready | null> {
    await this.notifications.lock(tx, tenantId, id);
    const row = await this.notifications.find(tx, tenantId, id);
    if (row?.status !== 'QUEUED') return null;
    const now = this.clock.now();
    const alert = await this.alerts.find(tx, tenantId, row.alertId);
    const attended = alert?.status === 'ACKNOWLEDGED' && alert.severity !== 'CRITICAL';
    if (!alert || alert.status === 'RESOLVED' || attended) return this.skip(tx, row, 'ALERT_OVER');
    const [person] = await this.directory.of(tx, tenantId, now, row.userId);
    if (!person || !isRecipient(person, alert, row.notice.reason)) return this.skip(tx, row, 'NO_ACCESS');
    const preferences = (await this.preferences.of(tx, tenantId, [row.userId])).get(row.userId) ?? EVERYTHING;
    const wanted = wants(preferences, alert.type);
    if (!(row.channel === 'SMS' ? wanted.sms : wanted.push)) return this.skip(tx, row, 'NOT_WANTED');
    if (row.channel === 'SMS' && !this.config.env.SMS_ALERTS_ENABLED) return this.skip(tx, row, 'SMS_OFF');
    const { language, numerals } = person;
    return { row, person, reader: { language, numerals, today: dhakaDate(now) } };
  }

  /** Takes the parts from the quota before sending; another try has paid already. */
  private async pay(tx: TxClient, row: NotificationRow, segments: number): Promise<boolean> {
    if (row.segments !== null) return true;
    const { id, tenantId, createdAt } = row;
    if (await this.usage.take(tx, tenantId, monthOf(createdAt), segments, this.clock.now())) {
      await this.notifications.update(tx, id, { segments });
      return true;
    }
    await this.skip(tx, row, 'QUOTA');
    return false;
  }

  private async sent(row: NotificationRow, providerId: string): Promise<void> {
    const sentAt = this.clock.now();
    await this.save(row.tenantId, (tx) =>
      this.notifications.update(tx, row.id, { status: 'SENT', sentAt, providerId, error: null }),
    );
  }

  /** Throws while another try can help, so that the queue makes one. */
  private async failed(row: NotificationRow, failure: IntegrationError): Promise<void> {
    const attempts = row.attempts + 1;
    const error = failure.code.slice(0, 64);
    if (failure.retryable && attempts < MAX_ATTEMPTS) {
      await this.save(row.tenantId, (tx) => this.notifications.update(tx, row.id, { attempts, error }));
      throw failure;
    }
    this.logger.warn({ notificationId: row.id, channel: row.channel, error }, 'Notification not delivered');
    await this.save(row.tenantId, async (tx) => {
      await this.notifications.lock(tx, row.tenantId, row.id);
      const now = await this.notifications.find(tx, row.tenantId, row.id);
      if (now?.status !== 'QUEUED') return;
      await this.end(tx, now, { status: 'FAILED', attempts, error });
    });
  }

  /** Not sent on purpose. */
  private async skip(tx: TxClient, row: NotificationRow, error: string): Promise<null> {
    await this.end(tx, row, { status: 'SKIPPED', error });
    return null;
  }

  /** It never went out: what a try has paid goes back. */
  private async end(
    tx: TxClient,
    { id, tenantId, createdAt, segments }: NotificationRow,
    data: { readonly status: 'FAILED' | 'SKIPPED'; readonly error: string; readonly attempts?: number },
  ): Promise<void> {
    if (segments !== null) await this.usage.giveBack(tx, tenantId, monthOf(createdAt), segments);
    await this.notifications.update(tx, id, { ...data, segments: null });
  }

  private save(tenantId: string, work: (tx: TxClient) => Promise<unknown>): Promise<unknown> {
    return this.db.run(tenantJobDb(tenantId), work);
  }
}
