import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import {
  ListNotificationsQuery,
  MarkReadDto,
  NotificationResponse,
  PreferencesResponse,
  SetPreferencesDto,
  SmsUsageQuery,
  SmsUsageResponse,
  UnreadResponse,
} from '../dto/notifications.dto';
import { NotificationsService } from '../services/notifications.service';

/** APIEndpoint §18.2. Everybody works on their own notifications and preferences only. */
@ApiTags('notifications')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @Capability('alert.view')
  @ApiOperation({ summary: 'What the member was told, newest first, in their language' })
  @ApiResponse({ status: 200, type: [NotificationResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListNotificationsQuery): Promise<Envelope<unknown>> {
    const page = await this.notifications.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post('notifications/read')
  @HttpCode(200)
  @Capability('alert.view')
  @ApiOperation({ summary: 'Mark some or all as read. Safe to repeat; the alert itself does not change' })
  @ApiResponse({ status: 200, type: UnreadResponse })
  markRead(@Ctx() ctx: RequestContext, @Body() dto: MarkReadDto): Promise<UnreadResponse> {
    return this.notifications.markRead(ctx, dto);
  }

  @Get('notification-preferences')
  @Capability('alert.view')
  @ApiOperation({ summary: 'Push and SMS by type of alert, in this tenant (M-21)' })
  @ApiResponse({ status: 200, type: PreferencesResponse })
  getPreferences(@Ctx() ctx: RequestContext): Promise<PreferencesResponse> {
    return this.notifications.getPreferences(ctx);
  }

  @Put('notification-preferences')
  @Capability('alert.view')
  @ApiOperation({ summary: 'Replace the preferences. Quiet hours are changed with PATCH /me' })
  @ApiResponse({ status: 200, type: PreferencesResponse })
  setPreferences(@Ctx() ctx: RequestContext, @Body() dto: SetPreferencesDto): Promise<PreferencesResponse> {
    return this.notifications.setPreferences(ctx, dto);
  }

  @Get('sms-usage')
  @Capability('sms_usage.view')
  @ApiOperation({ summary: 'SMS parts used in a month, the quota, and what became of the messages (OWNER)' })
  @ApiResponse({ status: 200, type: SmsUsageResponse })
  smsUsage(@Ctx() ctx: RequestContext, @Query() query: SmsUsageQuery): Promise<SmsUsageResponse> {
    return this.notifications.smsUsage(ctx, query.month);
  }
}
