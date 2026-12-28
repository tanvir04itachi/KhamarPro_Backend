import { Body, Controller, Get, Headers, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { type Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { AddMortalityDetailDto, UpdateDailyRecordDto } from '../dto/daily-record.dto';
import { DailyEntryDetailResponse, SavedDailyEntryResponse } from '../dto/daily-record.response';
import { DailyRecordsService } from '../services/daily-records.service';
import { savedEntryEnvelope } from './saved-entry.envelope';

/** One daily entry (APIEndpoint §9). The service checks farm and unit access through the batch. */
@ApiTags('daily-records')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('daily-records')
export class DailyRecordsController {
  constructor(private readonly records: DailyRecordsService) {}

  @Get(':entryId')
  @Capability('daily.view')
  @ApiOperation({ summary: 'One entry with its causes of death and edits (M-44)' })
  @ApiResponse({ status: 200, type: DailyEntryDetailResponse })
  async get(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
  ): Promise<DailyEntryDetailResponse> {
    return this.records.get(ctx, entryId);
  }

  @Patch(':entryId')
  @Capability('daily.update_today')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Correct an entry (M-44)',
    description:
      'A worker: only their own entry of today. OWNER and MANAGER: any day, with a reason for a past one. ' +
      'Every change is kept with the values before and after. 410 BATCH_CLOSED once the batch is locked.',
  })
  @ApiResponse({ status: 200, type: SavedDailyEntryResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
    @Body() dto: UpdateDailyRecordDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<Envelope<SavedDailyEntryResponse>> {
    const version = expectedVersion(ifMatch, dto.version);
    return savedEntryEnvelope(ctx, await this.records.update(ctx, entryId, dto, version));
  }

  @Post(':entryId/mortality-details')
  @Capability('daily.update_today')
  @ApiOperation({ summary: 'Add a cause to deaths already recorded (FR-DLY-02, M-42)' })
  @ApiResponse({ status: 201, type: SavedDailyEntryResponse })
  async addDetail(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
    @Body() dto: AddMortalityDetailDto,
  ): Promise<Envelope<SavedDailyEntryResponse>> {
    return savedEntryEnvelope(ctx, await this.records.addDetail(ctx, entryId, dto));
  }
}
