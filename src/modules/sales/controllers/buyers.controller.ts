import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { BuyerResponse, CreateBuyerDto, ListBuyersQuery, UpdateBuyerDto } from '../dto/buyer.dto';
import { AgingQuery, AgingResponse, BuyerLedgerResponse, LedgerQuery } from '../dto/ledger.dto';
import { BuyerLedgerService } from '../services/buyer-ledger.service';
import { BuyersService } from '../services/buyers.service';

/** Buyers and what they owe (APIEndpoint §15; M-85, W-41). */
@ApiTags('buyers')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('buyers')
export class BuyersController {
  constructor(
    private readonly buyers: BuyersService,
    private readonly ledger: BuyerLedgerService,
  ) {}

  @Get()
  @Capability('sale.view')
  @ApiOperation({ summary: 'Buyers of the tenant, oldest first' })
  @ApiResponse({ status: 200, type: [BuyerResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListBuyersQuery): Promise<Envelope<unknown>> {
    const page = await this.buyers.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('sale.create')
  @ApiOperation({ summary: 'Add a buyer (OWNER, MANAGER, ACCOUNTANT)' })
  @ApiResponse({ status: 201, type: BuyerResponse })
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateBuyerDto): Promise<BuyerResponse> {
    return this.buyers.create(ctx, dto);
  }

  // Before `:buyerId`, which would take it.
  @Get('aging')
  @Capability('finance.view')
  @ApiOperation({ summary: 'What all buyers owe, by the age of the sales (W-41)' })
  @ApiResponse({ status: 200, type: AgingResponse })
  aging(@Ctx() ctx: RequestContext, @Query() query: AgingQuery): Promise<AgingResponse> {
    return this.ledger.aging(ctx, query);
  }

  @Get(':buyerId')
  @Capability('sale.view')
  @ApiOperation({ summary: 'One buyer' })
  @ApiResponse({ status: 200, type: BuyerResponse })
  get(@Ctx() ctx: RequestContext, @Param('buyerId', IdParamPipe) buyerId: string): Promise<BuyerResponse> {
    return this.buyers.get(ctx, buyerId);
  }

  @Get(':buyerId/ledger')
  @Capability('finance.view')
  @ApiOperation({ summary: 'Sales and payments of a buyer with the balance, newest first (FR-SAL-02, W-41)' })
  @ApiResponse({ status: 200, type: BuyerLedgerResponse })
  async ledgerOf(
    @Ctx() ctx: RequestContext,
    @Param('buyerId', IdParamPipe) buyerId: string,
    @Query() query: LedgerQuery,
  ): Promise<Envelope<BuyerLedgerResponse>> {
    const { ledger, nextCursor, limit } = await this.ledger.of(ctx, buyerId, query);
    return new Envelope(ledger, { nextCursor, limit, total: null });
  }

  @Patch(':buyerId')
  @Capability('sale.create')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit a buyer',
    description: 'Fields left out stay; null clears an optional one.',
  })
  @ApiResponse({ status: 200, type: BuyerResponse })
  update(
    @Ctx() ctx: RequestContext,
    @Param('buyerId', IdParamPipe) buyerId: string,
    @Body() dto: UpdateBuyerDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<BuyerResponse> {
    return this.buyers.update(ctx, buyerId, dto, expectedVersion(ifMatch, dto.version));
  }
}
