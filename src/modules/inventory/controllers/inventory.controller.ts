import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { type Page } from '../../../shared/pagination/cursor';
import { CancelDto } from '../../payments';
import {
  AdjustmentResponse,
  ApproveAdjustmentDto,
  CreateAdjustmentDto,
  ListAdjustmentsQuery,
  RejectAdjustmentDto,
} from '../dto/adjustment.dto';
import { CreateItemDto, ItemResponse, ListItemsQuery, UpdateItemDto } from '../dto/item.dto';
import { CreatePurchaseDto, ListPurchasesQuery, PurchaseResponse } from '../dto/purchase.dto';
import {
  ExpiringLotResponse,
  ExpiringQuery,
  LotResponse,
  LotsQuery,
  MovementResponse,
  MovementsQuery,
  StockQuery,
  StockResponse,
} from '../dto/stock.dto';
import { AdjustmentsService } from '../services/adjustments.service';
import { ItemsService } from '../services/items.service';
import { PurchasesService } from '../services/purchases.service';
import { StockService } from '../services/stock.service';

const paged = (page: Page<unknown>): Envelope<unknown> =>
  new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });

/** Items, purchases and stock (APIEndpoint §13). The services check the farm access. */
@ApiTags('inventory')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly items: ItemsService,
    private readonly purchases: PurchasesService,
    private readonly stock: StockService,
    private readonly adjustments: AdjustmentsService,
  ) {}

  @Get('items')
  @Capability('stock.view')
  @ApiOperation({ summary: 'Item master of the tenant, oldest first (M-50, W-25)' })
  @ApiResponse({ status: 200, type: [ItemResponse] })
  async listItems(@Ctx() ctx: RequestContext, @Query() query: ListItemsQuery): Promise<Envelope<unknown>> {
    return paged(await this.items.list(ctx, query));
  }

  @Post('items')
  @Capability('stock.manage')
  @ApiOperation({ summary: 'Add an item (OWNER, MANAGER; FR-INV-01)' })
  @ApiResponse({ status: 201, type: ItemResponse })
  createItem(@Ctx() ctx: RequestContext, @Body() dto: CreateItemDto): Promise<ItemResponse> {
    return this.items.create(ctx, dto);
  }

  @Patch('items/:itemId')
  @Capability('stock.manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit an item (OWNER, MANAGER)',
    description: 'The unit cannot change once something was bought (400 hasStock).',
  })
  @ApiResponse({ status: 200, type: ItemResponse })
  updateItem(
    @Ctx() ctx: RequestContext,
    @Param('itemId', IdParamPipe) itemId: string,
    @Body() dto: UpdateItemDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ItemResponse> {
    return this.items.update(ctx, itemId, dto, expectedVersion(ifMatch, dto.version));
  }

  @Get('items/:itemId/lots')
  @Capability('stock.view')
  @ApiOperation({ summary: 'Lots in stock, in the order they are used up; at most 200 (M-47)' })
  @ApiResponse({ status: 200, type: [LotResponse] })
  lots(
    @Ctx() ctx: RequestContext,
    @Param('itemId', IdParamPipe) itemId: string,
    @Query() query: LotsQuery,
  ): Promise<LotResponse[]> {
    return this.stock.lots(ctx, itemId, query.farmId);
  }

  @Get('stock')
  @Capability('stock.view')
  @ApiOperation({ summary: 'Stock of a farm with its value and the days of feed left (AC-10, M-46, W-24)' })
  @ApiResponse({ status: 200, type: StockResponse })
  overview(@Ctx() ctx: RequestContext, @Query() query: StockQuery): Promise<StockResponse> {
    return this.stock.overview(ctx, query.farmId);
  }

  @Get('expiring')
  @Capability('stock.view')
  @ApiOperation({ summary: 'Lots that expire soon or have expired, soonest first; at most 200 (M-51)' })
  @ApiResponse({ status: 200, type: [ExpiringLotResponse] })
  expiring(@Ctx() ctx: RequestContext, @Query() query: ExpiringQuery): Promise<ExpiringLotResponse[]> {
    return this.stock.expiring(ctx, query);
  }

  @Get('movements')
  @Capability('stock.view')
  @ApiOperation({ summary: 'What came in and went out, newest day first (W-27)' })
  @ApiResponse({ status: 200, type: [MovementResponse] })
  async movements(@Ctx() ctx: RequestContext, @Query() query: MovementsQuery): Promise<Envelope<unknown>> {
    return paged(await this.stock.movements(ctx, query));
  }

  @Get('adjustments')
  @Capability('stock.view')
  @ApiOperation({ summary: 'Stock adjustments, oldest first; ?status=PENDING for the queue (W-27)' })
  @ApiResponse({ status: 200, type: [AdjustmentResponse] })
  async listAdjustments(
    @Ctx() ctx: RequestContext,
    @Query() query: ListAdjustmentsQuery,
  ): Promise<Envelope<unknown>> {
    return paged(await this.adjustments.list(ctx, query));
  }

  @Post('adjustments')
  @Capability('stock.manage')
  @ApiOperation({
    summary: 'Correct the stock (OWNER, MANAGER; FR-INV-06, M-49)',
    description: 'That of an owner counts at once, that of a manager when an owner has approved it.',
  })
  @ApiResponse({ status: 201, type: AdjustmentResponse })
  createAdjustment(
    @Ctx() ctx: RequestContext,
    @Body() dto: CreateAdjustmentDto,
  ): Promise<AdjustmentResponse> {
    return this.adjustments.create(ctx, dto);
  }

  @Post('adjustments/:adjustmentId/approve')
  @HttpCode(200)
  @Capability('stock.approve_adjustment')
  @ApiOperation({ summary: 'Approve: the stock changes now (OWNER)' })
  @ApiResponse({ status: 200, type: AdjustmentResponse })
  approveAdjustment(
    @Ctx() ctx: RequestContext,
    @Param('adjustmentId', IdParamPipe) adjustmentId: string,
    @Body() dto: ApproveAdjustmentDto,
  ): Promise<AdjustmentResponse> {
    return this.adjustments.decide(ctx, adjustmentId, 'APPROVED', dto.note ?? null);
  }

  @Post('adjustments/:adjustmentId/reject')
  @HttpCode(200)
  @Capability('stock.approve_adjustment')
  @ApiOperation({ summary: 'Reject with a reason: the stock stays as it is (OWNER)' })
  @ApiResponse({ status: 200, type: AdjustmentResponse })
  rejectAdjustment(
    @Ctx() ctx: RequestContext,
    @Param('adjustmentId', IdParamPipe) adjustmentId: string,
    @Body() dto: RejectAdjustmentDto,
  ): Promise<AdjustmentResponse> {
    return this.adjustments.decide(ctx, adjustmentId, 'REJECTED', dto.note);
  }

  @Get('purchases')
  @Capability('supplier.view')
  @ApiOperation({ summary: 'Purchases, newest day first (W-26)' })
  @ApiResponse({ status: 200, type: [PurchaseResponse] })
  async listPurchases(
    @Ctx() ctx: RequestContext,
    @Query() query: ListPurchasesQuery,
  ): Promise<Envelope<unknown>> {
    return paged(await this.purchases.list(ctx, query));
  }

  @Post('purchases')
  @Capability('stock.manage')
  @ApiOperation({
    summary: 'Record a purchase (OWNER, MANAGER; FR-INV-02, M-48)',
    description:
      'Fills the stock in the same step. Transport and discount are shared by line value. What was paid is ' +
      'a payment to the supplier; what was paid in advance is used next. A wrong purchase is cancelled.',
  })
  @ApiResponse({ status: 201, type: PurchaseResponse })
  createPurchase(@Ctx() ctx: RequestContext, @Body() dto: CreatePurchaseDto): Promise<PurchaseResponse> {
    return this.purchases.create(ctx, dto);
  }

  @Get('purchases/:purchaseId')
  @Capability('supplier.view')
  @ApiOperation({ summary: 'One purchase' })
  @ApiResponse({ status: 200, type: PurchaseResponse })
  purchase(
    @Ctx() ctx: RequestContext,
    @Param('purchaseId', IdParamPipe) purchaseId: string,
  ): Promise<PurchaseResponse> {
    return this.purchases.get(ctx, purchaseId);
  }

  @Post('purchases/:purchaseId/cancel')
  @HttpCode(200)
  @Capability('purchase.cancel')
  @ApiOperation({
    summary: 'Cancel a wrong purchase, with a reason (OWNER); then enter it again',
    description:
      'The goods leave the stock and what was used since gets its cost as if they had never come; what only ' +
      'they covered is used without stock. The payment made with it is cancelled, other payments for it are ' +
      'an advance again.',
  })
  @ApiResponse({ status: 200, type: PurchaseResponse })
  cancelPurchase(
    @Ctx() ctx: RequestContext,
    @Param('purchaseId', IdParamPipe) purchaseId: string,
    @Body() dto: CancelDto,
  ): Promise<PurchaseResponse> {
    return this.purchases.cancel(ctx, purchaseId, dto.reason);
  }
}
