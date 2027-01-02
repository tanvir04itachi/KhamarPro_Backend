import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { dealerOf } from '../domain/dealer-of';
import {
  LedgerQuery,
  LedgerResponse,
  RecordEntryDto,
  ResolveDisputeDto,
  ReverseEntryDto,
  SavedEntryResponse,
} from '../dto/ledger.dto';
import { DealerLedgerService } from '../services/dealer-ledger.service';
import { DisputesService } from '../services/disputes.service';

/** Accounts of the dealer with its farmers (APIEndpoint §22.1; D-05..D-07). Lines are never changed. */
@ApiTags('dealer')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('dealer/ledger')
export class DealerLedgerController {
  constructor(
    private readonly ledger: DealerLedgerService,
    private readonly disputes: DisputesService,
  ) {}

  @Get()
  @Capability('dealer_account.view')
  @ApiOperation({ summary: 'The account with a farmer: balance and lines, newest first' })
  @ApiResponse({ status: 200, type: LedgerResponse })
  async list(@Ctx() ctx: RequestContext, @Query() query: LedgerQuery): Promise<Envelope<LedgerResponse>> {
    dealerOf(ctx);
    const { ledger, nextCursor, limit } = await this.ledger.of(ctx, query.linkId, query);
    return new Envelope(ledger, { nextCursor, limit, total: null });
  }

  @Post()
  @Capability('dealer_ledger.record')
  @ApiOperation({
    summary: 'Write down goods on credit, a payment, a buy-back, a discount or an adjustment',
    description:
      'The farmer sees the same line at once. After the farm stopped sharing: 410 CONSENT_REVOKED for what ' +
      'adds to the debt; payments and other settlements still go in.',
  })
  @ApiResponse({ status: 201, type: SavedEntryResponse })
  record(@Ctx() ctx: RequestContext, @Body() dto: RecordEntryDto): Promise<SavedEntryResponse> {
    return this.ledger.record(ctx, dto);
  }

  @Post(':entryId/reverse')
  @HttpCode(200)
  @Capability('dealer_ledger.reverse')
  @ApiOperation({
    summary: 'Take a wrong line back with an opposite one (DEALER_ADMIN, BR-11)',
    description:
      'Answers with the new REVERSAL line. An open dispute about the line is settled as CORRECTED.',
  })
  @ApiResponse({ status: 200, type: SavedEntryResponse })
  reverse(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
    @Body() dto: ReverseEntryDto,
  ): Promise<SavedEntryResponse> {
    return this.ledger.reverse(ctx, entryId, dto.reason);
  }

  @Post(':entryId/dispute-resolution')
  @HttpCode(200)
  @Capability('dealer_ledger.reverse')
  @ApiOperation({ summary: 'Answer the dispute of the farmer about a line (DEALER_ADMIN, FR-DLR-06)' })
  @ApiResponse({ status: 200, type: SavedEntryResponse })
  resolve(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
    @Body() dto: ResolveDisputeDto,
  ): Promise<SavedEntryResponse> {
    return this.disputes.resolve(ctx, entryId, dto);
  }
}
