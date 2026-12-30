import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  CreateHealthEventDto,
  HealthEventDetailResponse,
  ListHealthEventsQuery,
} from '../dto/health-event.dto';
import { TaskDetailResponse } from '../dto/schedule-task.dto';
import { WithdrawalStatusQuery, WithdrawalStatusResponse } from '../dto/withdrawal.dto';
import { HealthEventsService } from '../services/health-events.service';
import { ScheduleTasksService } from '../services/schedule-tasks.service';
import { WithdrawalService } from '../services/withdrawal.service';
import { healthEventEnvelope } from './health-event.envelope';

/** Schedule and health records of a batch (APIEndpoint §14). */
@ApiTags('health')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'batchId', kind: 'batch' })
@Controller('batches/:batchId')
export class BatchHealthController {
  constructor(
    private readonly tasks: ScheduleTasksService,
    private readonly events: HealthEventsService,
    private readonly withdrawals: WithdrawalService,
  ) {}

  @Get('schedule')
  @Capability('health.view')
  @ApiOperation({ summary: 'All tasks of a batch by date (FR-HLT-02, M-54)' })
  @ApiResponse({ status: 200, type: [TaskDetailResponse] })
  schedule(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
  ): Promise<TaskDetailResponse[]> {
    return this.tasks.ofBatch(ctx, batchId);
  }

  @Get('withdrawal-status')
  @Capability('health.view')
  @ApiOperation({
    summary: 'Whether the batch may be sold on a day (FR-HLT-07, FR-HLT-18)',
    description:
      'Only data an expert approved blocks a sale, up to and including blockedUntil. For everything else, ' +
      'also a medicine whose period is not known, the seller has to ask a vet.',
  })
  @ApiResponse({ status: 200, type: WithdrawalStatusResponse })
  withdrawalStatus(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: WithdrawalStatusQuery,
  ): Promise<WithdrawalStatusResponse> {
    return this.withdrawals.status(ctx, batchId, query.date);
  }

  @Get('health-events')
  @Capability('health.view')
  @ApiOperation({
    summary: 'Health records of a batch, newest first; cancelled ones too. Diseases need disease.view',
  })
  @ApiResponse({ status: 200, type: [HealthEventDetailResponse] })
  async list(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: ListHealthEventsQuery,
  ): Promise<Envelope<unknown>> {
    const page = await this.events.list(ctx, batchId, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  // Which role may write which type is checked by the service.
  @Post('health-events')
  @Capability('health.view')
  @ApiOperation({
    summary: 'Record a vaccination or treatment (OWNER, MANAGER, WORKER) or a disease (also VET; M-56, M-58)',
    description:
      'With itemId it leaves the stock and is charged to the batch; 422 INSUFFICIENT_STOCK for more than ' +
      'there is, unless negativeStockOverride gives a reason. With scheduleTaskId the task is done too. ' +
      'A DISEASE has symptoms, photos or a note; when it may have to be reported, notifiable tells whom to ' +
      'contact. Beyond the back-date window only OWNER and MANAGER (422 BACKDATE_WINDOW_EXCEEDED).',
  })
  @ApiResponse({ status: 201, type: HealthEventDetailResponse })
  async create(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CreateHealthEventDto,
  ): Promise<Envelope<HealthEventDetailResponse>> {
    return healthEventEnvelope(ctx, await this.events.create(ctx, batchId, dto));
  }
}
