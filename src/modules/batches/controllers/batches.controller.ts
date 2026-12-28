import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CreateBatchDto, ListBatchesQuery, UpdateBatchDto } from '../dto/batch.dto';
import { BatchDetailResponse, BatchResponse } from '../dto/batch.response';
import { BatchKpiResponse } from '../dto/batch-kpi.response';
import { AdjustmentResponse, CloseBatchDto, CreateAdjustmentDto } from '../dto/close-batch.dto';
import { BatchClosingService } from '../services/batch-closing.service';
import { BatchKpiService } from '../services/batch-kpi.service';
import { BatchesService } from '../services/batches.service';

const BATCH: Parameters<typeof FarmScope>[0] = { param: 'batchId', kind: 'batch' };

/** Batches (APIEndpoint §8; FR-BAT-01..08, -10). */
@ApiTags('batches')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('batches')
export class BatchesController {
  constructor(
    private readonly batches: BatchesService,
    private readonly kpis: BatchKpiService,
    private readonly closing: BatchClosingService,
  ) {}

  @Get()
  @Capability('batch.view')
  @ApiOperation({ summary: 'The batches the member may see, oldest first (M-31, W-15)' })
  @ApiResponse({ status: 200, type: [BatchResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListBatchesQuery): Promise<Envelope<unknown>> {
    const page = await this.batches.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('batch.create')
  @ApiOperation({
    summary: 'Place a batch (OWNER, MANAGER)',
    description:
      'Copies the template in use and makes the unit ACTIVE. 409 UNIT_OCCUPIED when a batch already runs ' +
      'in a unit that takes one; 400 unitNotReady while it is being cleaned, rested or repaired.',
  })
  @ApiResponse({ status: 201, type: BatchDetailResponse })
  async create(@Ctx() ctx: RequestContext, @Body() dto: CreateBatchDto): Promise<BatchDetailResponse> {
    return this.batches.create(ctx, dto);
  }

  @Get(':batchId')
  @FarmScope(BATCH)
  @Capability('batch.view')
  @ApiOperation({ summary: 'One batch with the template it was started from (M-32, W-16)' })
  @ApiResponse({ status: 200, type: BatchDetailResponse })
  async get(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
  ): Promise<BatchDetailResponse> {
    return this.batches.get(ctx, batchId);
  }

  @Patch(':batchId')
  @FarmScope(BATCH)
  @Capability('batch.update')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit a batch (OWNER, MANAGER)',
    description:
      'Placement figures (startDate, initialQty, initialAvgWeightKg, unitCost, extraCosts) only by an ' +
      'OWNER with a reason, which is logged. 410 BATCH_CLOSED once closed.',
  })
  @ApiResponse({ status: 200, type: BatchDetailResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: UpdateBatchDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<BatchDetailResponse> {
    return this.batches.update(ctx, batchId, dto, expectedVersion(ifMatch, dto.version));
  }

  @Get(':batchId/kpis')
  @FarmScope(BATCH)
  @Capability('batch.view')
  @ApiOperation({ summary: 'Population, mortality, feed, weight, FCR, EPEF and cost (FR-BAT-08)' })
  @ApiResponse({ status: 200, type: BatchKpiResponse })
  async kpi(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
  ): Promise<BatchKpiResponse> {
    return this.kpis.get(ctx, batchId);
  }

  @Post(':batchId/close')
  @HttpCode(200)
  @FarmScope(BATCH)
  @Capability('batch.close')
  @ApiOperation({
    summary: 'Close a batch (FR-BAT-07)',
    description:
      'Every bird or fish left must be given as culls or lost (BR-02): 422 BATCH_HAS_POPULATION for too ' +
      'few, 422 POPULATION_EXCEEDED for too many. The unit goes to CLEANING after its last batch.',
  })
  @ApiResponse({ status: 200, type: BatchDetailResponse })
  async close(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CloseBatchDto,
  ): Promise<BatchDetailResponse> {
    return this.closing.close(ctx, batchId, dto);
  }

  @Post(':batchId/adjustments')
  @FarmScope(BATCH)
  @Capability('batch.adjust_closed')
  @ApiOperation({
    summary: 'Correct a closed batch, with a reason (OWNER; AC-13)',
    description: 'Signed changes to the totals. The birds stay accounted for, so the counts add up to zero.',
  })
  @ApiResponse({ status: 201, type: AdjustmentResponse })
  async adjust(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CreateAdjustmentDto,
  ): Promise<AdjustmentResponse> {
    return this.closing.adjust(ctx, batchId, dto);
  }
}
