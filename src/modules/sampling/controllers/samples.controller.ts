import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  CreateSampleDto,
  GrowthCurveResponse,
  ListSamplesQuery,
  SampleDetailResponse,
} from '../dto/sample.dto';
import { SamplesService } from '../services/samples.service';

/** Growth sampling (APIEndpoint §10). */
@ApiTags('sampling')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'batchId', kind: 'batch' })
@Controller('batches/:batchId')
export class SamplesController {
  constructor(private readonly samples: SamplesService) {}

  @Get('samples')
  @Capability('sample.view')
  @ApiOperation({ summary: 'Weight samples of a batch, newest first' })
  @ApiResponse({ status: 200, type: [SampleDetailResponse] })
  async list(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: ListSamplesQuery,
  ): Promise<Envelope<unknown>> {
    const page = await this.samples.list(ctx, batchId, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post('samples')
  @Capability('sample.record')
  @ApiOperation({
    summary: 'Record a weighing (OWNER, MANAGER, WORKER; M-72)',
    description:
      'Average weight, uniformity and deviation from the template curve are computed. A sample cannot be ' +
      'changed; when a day is weighed again the later one counts.',
  })
  @ApiResponse({ status: 201, type: SampleDetailResponse })
  create(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CreateSampleDto,
  ): Promise<SampleDetailResponse> {
    return this.samples.create(ctx, batchId, dto);
  }

  @Get('growth-curve')
  @Capability('sample.view')
  @ApiOperation({ summary: 'Weights against the template curve (FR-SMP-02, M-73)' })
  @ApiResponse({ status: 200, type: GrowthCurveResponse })
  growthCurve(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
  ): Promise<GrowthCurveResponse> {
    return this.samples.growthCurve(ctx, batchId);
  }
}
