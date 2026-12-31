import { Inject, Injectable } from '@nestjs/common';
import { type AlertType, type Prisma } from '@prisma/client';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { AlertNoticeService, visibleTypes } from '../../alerts';
import { type DirectoryEntry, MemberDirectoryService } from '../../identity';
import { monthOf, monthRange } from '../domain/month';
import { type ChannelChoice, EVERYTHING, type Preferences } from '../domain/preferences';
import { type Reader, textOf } from '../domain/templates';
import {
  type ListNotificationsQuery,
  type MarkReadDto,
  type NotificationResponse,
  type PreferencesResponse,
  type SetPreferencesDto,
  type SmsUsageResponse,
  type UnreadResponse,
} from '../dto/notifications.dto';
import { type NotificationRow, NotificationsRepository } from '../repositories/notifications.repository';
import { PreferencesRepository } from '../repositories/preferences.repository';
import { SmsUsageRepository } from '../repositories/sms-usage.repository';

/** What a member sees and sets: the list in the app, the preferences and the use of SMS (APIEndpoint §18.2). */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly alerts: AlertNoticeService,
    private readonly directory: MemberDirectoryService,
    private readonly notifications: NotificationsRepository,
    private readonly preferences: PreferencesRepository,
    private readonly usage: SmsUsageRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** In the language of the person now, not of when it was made. */
  async list(ctx: RequestContext, query: ListNotificationsQuery): Promise<Page<NotificationResponse>> {
    const who = this.reading(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.notifications.page(tx, who, query.unread === 'true', limit, after);
      const page = toPage(rows, limit, (n) => ({ key: n.createdAt.toISOString(), id: n.id }));
      const me = await this.me(tx, ctx, who.tenantId);
      const reader: Reader = {
        language: me?.language ?? ctx.lang,
        numerals: me?.numerals ?? 'BN',
        today: dhakaDate(this.clock.now()),
      };
      return { ...page, items: page.items.map((n) => view(n, reader)) };
    });
  }

  async markRead(ctx: RequestContext, dto: MarkReadDto): Promise<UnreadResponse> {
    if ((dto.ids === undefined) === (dto.all === undefined)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'ids', issue: 'idsOrAll' }]);
    }
    const who = this.reading(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.notifications.markRead(tx, who, dto.ids ?? null, this.clock.now());
      return { unread: await this.notifications.unread(tx, who) };
    });
  }

  async getPreferences(ctx: RequestContext): Promise<PreferencesResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const saved = (await this.preferences.of(tx, tenantId, [ctx.userId])).get(ctx.userId);
      return this.preferencesView(tx, ctx, tenantId, saved ?? EVERYTHING);
    });
  }

  /** Replaces all of them. */
  async setPreferences(ctx: RequestContext, dto: SetPreferencesDto): Promise<PreferencesResponse> {
    const tenantId = this.tenant(ctx);
    const types: Partial<Record<AlertType, ChannelChoice>> = {};
    for (const { type, push, sms } of dto.types ?? []) if (!push || !sms) types[type] = { push, sms };
    const wanted: Preferences = { push: dto.push, sms: dto.sms, types };
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.preferences.save(tx, tenantId, ctx.userId, wanted, this.clock.now());
      return this.preferencesView(tx, ctx, tenantId, wanted);
    });
  }

  async smsUsage(ctx: RequestContext, asked: string | undefined): Promise<SmsUsageResponse> {
    const tenantId = this.tenant(ctx);
    const month = asked ?? monthOf(this.clock.now());
    const { from, to } = monthRange(month);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const counts = await this.notifications.countSms(tx, tenantId, from, to);
      const count = (status: Parameters<typeof counts.get>[0]): number => counts.get(status) ?? 0;
      return {
        month,
        enabled: this.config.env.SMS_ALERTS_ENABLED,
        ...(await this.usage.of(tx, tenantId, month)),
        messages: {
          sent: count('SENT') + count('DELIVERED'),
          queued: count('QUEUED'),
          failed: count('FAILED'),
          skipped: count('SKIPPED'),
        },
      };
    });
  }

  private async preferencesView(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    { push, sms, types }: Preferences,
  ): Promise<PreferencesResponse> {
    const me = await this.me(tx, ctx, tenantId);
    return {
      push,
      sms,
      smsEnabled: this.config.env.SMS_ALERTS_ENABLED,
      quietHours: me?.quietHours ?? null,
      types: visibleTypes(ctx.capabilities).map((type) => ({ type, push: true, sms: true, ...types[type] })),
    };
  }

  private async me(tx: TxClient, ctx: RequestContext, tenantId: string): Promise<DirectoryEntry | undefined> {
    return (await this.directory.of(tx, tenantId, this.clock.now(), ctx.userId))[0];
  }

  /** Whoever lost a farm or a right no longer reads about it. */
  private reading(ctx: RequestContext): { tenantId: string; userId: string; alert: Prisma.AlertWhereInput } {
    return { tenantId: this.tenant(ctx), userId: ctx.userId, alert: this.alerts.visibleTo(ctx) };
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

function view(n: NotificationRow, reader: Reader): NotificationResponse {
  const { type, severity, farmId, batchId } = n.alert;
  return {
    id: n.id,
    alertId: n.alertId,
    farmId,
    batchId,
    type,
    severity,
    reason: n.notice.reason,
    ...textOf(n.notice, reader),
    createdAt: n.createdAt.toISOString(),
    readAt: n.readAt?.toISOString() ?? null,
  };
}
