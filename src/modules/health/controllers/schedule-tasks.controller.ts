import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  CompleteTaskDto,
  ListTasksQuery,
  RescheduledTaskResponse,
  RescheduleImpactQuery,
  RescheduleImpactResponse,
  RescheduleTaskDto,
  SkipTaskDto,
  TaskDetailResponse,
} from '../dto/schedule-task.dto';
import { ScheduleTasksService } from '../services/schedule-tasks.service';

/** Tasks across batches (APIEndpoint §14). The service checks farm and unit access through the batch. */
@ApiTags('health')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('schedule-tasks')
export class ScheduleTasksController {
  constructor(private readonly tasks: ScheduleTasksService) {}

  @Get()
  @Capability('health.view')
  @ApiOperation({ summary: 'Tasks of the running batches, soonest first (M-20, W-30)' })
  @ApiResponse({ status: 200, type: [TaskDetailResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListTasksQuery): Promise<Envelope<unknown>> {
    const page = await this.tasks.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post(':taskId/complete')
  @HttpCode(200)
  @Capability('health.administer')
  @ApiOperation({
    summary: 'Mark a task done (OWNER, MANAGER, WORKER; M-55)',
    description:
      'A vaccination or treatment needs the health record of what was given; recording that with ' +
      'scheduleTaskId completes the task as well. Safe to repeat.',
  })
  @ApiResponse({ status: 200, type: TaskDetailResponse })
  complete(
    @Ctx() ctx: RequestContext,
    @Param('taskId', IdParamPipe) taskId: string,
    @Body() dto: CompleteTaskDto,
  ): Promise<TaskDetailResponse> {
    return this.tasks.complete(ctx, taskId, dto);
  }

  @Get(':taskId/reschedule-impact')
  @Capability('health.view')
  @ApiOperation({ summary: 'Which tasks a new date would move (M-57)' })
  @ApiResponse({ status: 200, type: RescheduleImpactResponse })
  impact(
    @Ctx() ctx: RequestContext,
    @Param('taskId', IdParamPipe) taskId: string,
    @Query() query: RescheduleImpactQuery,
  ): Promise<RescheduleImpactResponse> {
    return this.tasks.impact(ctx, taskId, query.newDueDate);
  }

  @Post(':taskId/reschedule')
  @HttpCode(200)
  @Capability('health.prescribe')
  @ApiOperation({
    summary: 'Move a task, with a reason (OWNER, MANAGER, VET; FR-HLT-05)',
    description:
      'Putting off a vaccination or treatment moves the later open ones of the same kind by as many days.',
  })
  @ApiResponse({ status: 200, type: RescheduledTaskResponse })
  reschedule(
    @Ctx() ctx: RequestContext,
    @Param('taskId', IdParamPipe) taskId: string,
    @Body() dto: RescheduleTaskDto,
  ): Promise<RescheduledTaskResponse> {
    return this.tasks.reschedule(ctx, taskId, dto);
  }

  @Post(':taskId/skip')
  @HttpCode(200)
  @Capability('health.prescribe')
  @ApiOperation({ summary: 'Leave a task out, with a reason (OWNER, MANAGER, VET; FR-HLT-05)' })
  @ApiResponse({ status: 200, type: TaskDetailResponse })
  skip(
    @Ctx() ctx: RequestContext,
    @Param('taskId', IdParamPipe) taskId: string,
    @Body() dto: SkipTaskDto,
  ): Promise<TaskDetailResponse> {
    return this.tasks.skip(ctx, taskId, dto);
  }
}
