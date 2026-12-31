import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { SetThresholdDto, ThresholdResponse, ThresholdsQuery } from '../dto/alert-thresholds.dto';
import { AlertThresholdsService } from '../services/alert-thresholds.service';

/** Alert thresholds (APIEndpoint §18; FR-ALT-02). */
@ApiTags('alerts')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('alert-thresholds')
export class AlertThresholdsController {
  constructor(private readonly thresholds: AlertThresholdsService) {}

  @Get()
  @Capability('alert_threshold.view')
  @ApiOperation({ summary: 'What applies to a batch, a farm or the tenant (OWNER, MANAGER; W-ALT-01)' })
  @ApiResponse({ status: 200, type: [ThresholdResponse] })
  list(@Ctx() ctx: RequestContext, @Query() query: ThresholdsQuery): Promise<ThresholdResponse[]> {
    return this.thresholds.list(ctx, query);
  }

  @Put()
  @Capability('alert_threshold.manage')
  @ApiOperation({
    summary: 'Set the thresholds of a type for the tenant, a farm or a batch (OWNER)',
    description:
      'Replaces what this level said before. It counts from the next check: the next change of the batch ' +
      'or stock, or the next scheduled one.',
  })
  @ApiResponse({ status: 200, type: [ThresholdResponse] })
  set(@Ctx() ctx: RequestContext, @Body() dto: SetThresholdDto): Promise<ThresholdResponse[]> {
    return this.thresholds.set(ctx, dto);
  }
}
