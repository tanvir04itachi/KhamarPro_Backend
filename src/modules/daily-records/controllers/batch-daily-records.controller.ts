import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CreateDailyRecordDto, ListDailyRecordsQuery, PrefillQuery } from '../dto/daily-record.dto';
import { DayResponse, PrefillResponse, SavedDailyEntryResponse } from '../dto/daily-record.response';
import { DailyRecordsService } from '../services/daily-records.service';
import { PrefillService } from '../services/prefill.service';
import { savedEntryEnvelope } from './saved-entry.envelope';

/** Daily records of a batch (APIEndpoint §9). */
@ApiTags('daily-records')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'batchId', kind: 'batch' })
@Controller('batches/:batchId/daily-records')
export class BatchDailyRecordsController {
  constructor(
    private readonly records: DailyRecordsService,
    private readonly prefills: PrefillService,
  ) {}

  @Get()
  @Capability('daily.view')
  @ApiOperation({ summary: 'The merged days with their entries, newest first (W-21)' })
  @ApiResponse({ status: 200, type: [DayResponse] })
  async list(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: ListDailyRecordsQuery,
  ): Promise<Envelope<unknown>> {
    const page = await this.records.list(ctx, batchId, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Get('prefill')
  @Capability('daily.view')
  @ApiOperation({ summary: 'The day before and the target for the age (FR-DLY-04, M-40)' })
  @ApiResponse({ status: 200, type: PrefillResponse })
  async prefill(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: PrefillQuery,
  ): Promise<PrefillResponse> {
    return this.prefills.get(ctx, batchId, query.date);
  }

  @Post()
  @Capability('daily.create')
  @ApiOperation({
    summary: 'Record a day (OWNER, MANAGER, WORKER; M-40)',
    description:
      'Several entries of a day add up. 422 POPULATION_EXCEEDED for more deaths than living birds. Beyond ' +
      'the back-date window: 422 BACKDATE_WINDOW_EXCEEDED without lateReason; with it, the entry of a ' +
      'worker waits for approval and does not count until then (warning LATE_ENTRY).',
  })
  @ApiResponse({ status: 201, type: SavedDailyEntryResponse })
  async create(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CreateDailyRecordDto,
  ): Promise<Envelope<SavedDailyEntryResponse>> {
    return savedEntryEnvelope(ctx, await this.records.create(ctx, batchId, dto));
  }
}
