import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  AcknowledgeAlertDto,
  AlertDetailResponse,
  ListAlertsQuery,
  ResolveAlertDto,
  SnoozeAlertDto,
  TickChecklistDto,
} from '../dto/alert.dto';
import { AlertsService } from '../services/alerts.service';

/** The alert inbox (APIEndpoint §18). The service checks farm, unit and what the role may read. */
@ApiTags('alerts')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  @Capability('alert.view')
  @ApiOperation({ summary: 'The alerts the member may see, newest first (M-18, W-07)' })
  @ApiResponse({ status: 200, type: [AlertDetailResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListAlertsQuery): Promise<Envelope<unknown>> {
    const page = await this.alerts.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Get(':alertId')
  @Capability('alert.view')
  @ApiOperation({ summary: 'One alert with its figures, threshold, checklist and suggestions (M-19)' })
  @ApiResponse({ status: 200, type: AlertDetailResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('alertId', IdParamPipe) alertId: string,
  ): Promise<AlertDetailResponse> {
    return this.alerts.get(ctx, alertId);
  }

  @Post(':alertId/acknowledge')
  @HttpCode(200)
  @Capability('alert.handle')
  @ApiOperation({ summary: 'Somebody has seen it and looks after it. Safe to repeat' })
  @ApiResponse({ status: 200, type: AlertDetailResponse })
  acknowledge(
    @Ctx() ctx: RequestContext,
    @Param('alertId', IdParamPipe) alertId: string,
    @Body() dto: AcknowledgeAlertDto,
  ): Promise<AlertDetailResponse> {
    return this.alerts.acknowledge(ctx, alertId, dto);
  }

  @Post(':alertId/snooze')
  @HttpCode(200)
  @Capability('alert.handle')
  @ApiOperation({ summary: 'Remind me later; it is open again at `until`' })
  @ApiResponse({ status: 200, type: AlertDetailResponse })
  snooze(
    @Ctx() ctx: RequestContext,
    @Param('alertId', IdParamPipe) alertId: string,
    @Body() dto: SnoozeAlertDto,
  ): Promise<AlertDetailResponse> {
    return this.alerts.snooze(ctx, alertId, dto);
  }

  @Post(':alertId/resolve')
  @HttpCode(200)
  @Capability('alert.resolve')
  @ApiOperation({ summary: 'Settled, with a note (OWNER, MANAGER). Final' })
  @ApiResponse({ status: 200, type: AlertDetailResponse })
  resolve(
    @Ctx() ctx: RequestContext,
    @Param('alertId', IdParamPipe) alertId: string,
    @Body() dto: ResolveAlertDto,
  ): Promise<AlertDetailResponse> {
    return this.alerts.resolve(ctx, alertId, dto);
  }

  @Post(':alertId/checklist')
  @HttpCode(200)
  @Capability('alert.handle')
  @ApiOperation({ summary: 'Tick an item of the checklist, or take the tick back (X-14)' })
  @ApiResponse({ status: 200, type: AlertDetailResponse })
  tick(
    @Ctx() ctx: RequestContext,
    @Param('alertId', IdParamPipe) alertId: string,
    @Body() dto: TickChecklistDto,
  ): Promise<AlertDetailResponse> {
    return this.alerts.tick(ctx, alertId, dto);
  }
}
