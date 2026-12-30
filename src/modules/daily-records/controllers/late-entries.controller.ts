import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  ApproveLateEntryDto,
  LateEntryResponse,
  ListLateEntriesQuery,
  RejectLateEntryDto,
} from '../dto/late-entry.dto';
import { LateApprovalsService } from '../services/late-approvals.service';

/** Late entries waiting for a manager (APIEndpoint §9; BR-05, W-22). */
@ApiTags('daily-records')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Capability('daily.approve_late')
@Controller('approvals/late-entries')
export class LateEntriesController {
  constructor(private readonly approvals: LateApprovalsService) {}

  @Get()
  @ApiOperation({ summary: 'The queue, oldest first; ?status= for decided ones (W-22)' })
  @ApiResponse({ status: 200, type: [LateEntryResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListLateEntriesQuery): Promise<Envelope<unknown>> {
    const page = await this.approvals.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post(':approvalId/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve: the entry counts from now on' })
  @ApiResponse({ status: 200, type: LateEntryResponse })
  async approve(
    @Ctx() ctx: RequestContext,
    @Param('approvalId', IdParamPipe) approvalId: string,
    @Body() dto: ApproveLateEntryDto,
  ): Promise<LateEntryResponse> {
    const override = dto.negativeStockOverride?.reason.trim();
    return this.approvals.decide(ctx, approvalId, 'APPROVED', dto.note ?? null, override);
  }

  @Post(':approvalId/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject with a reason: the entry stays visible and never counts' })
  @ApiResponse({ status: 200, type: LateEntryResponse })
  async reject(
    @Ctx() ctx: RequestContext,
    @Param('approvalId', IdParamPipe) approvalId: string,
    @Body() dto: RejectLateEntryDto,
  ): Promise<LateEntryResponse> {
    return this.approvals.decide(ctx, approvalId, 'REJECTED', dto.note);
  }
}
