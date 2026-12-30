import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CancelHealthEventDto, HealthEventDetailResponse } from '../dto/health-event.dto';
import { HealthEventsService } from '../services/health-events.service';

/** One health record (APIEndpoint §14). The service checks farm and unit access through the batch. */
@ApiTags('health')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('health-events')
export class HealthEventsController {
  constructor(private readonly events: HealthEventsService) {}

  @Get(':eventId')
  @Capability('health.view')
  @ApiOperation({ summary: 'One health record' })
  @ApiResponse({ status: 200, type: HealthEventDetailResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('eventId', IdParamPipe) eventId: string,
  ): Promise<HealthEventDetailResponse> {
    return this.events.get(ctx, eventId);
  }

  @Post(':eventId/cancel')
  @HttpCode(200)
  @Capability('stock.manage')
  @ApiOperation({
    summary: 'Cancel a wrong record, with a reason (OWNER, MANAGER)',
    description:
      'What it took goes back to the stock and its task is open again. The record stays visible as ' +
      'cancelled. 410 BATCH_CLOSED once the batch is locked.',
  })
  @ApiResponse({ status: 200, type: HealthEventDetailResponse })
  cancel(
    @Ctx() ctx: RequestContext,
    @Param('eventId', IdParamPipe) eventId: string,
    @Body() dto: CancelHealthEventDto,
  ): Promise<HealthEventDetailResponse> {
    return this.events.cancel(ctx, eventId, dto.reason);
  }
}
