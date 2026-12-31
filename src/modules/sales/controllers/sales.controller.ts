import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CancelDto } from '../dto/payment.dto';
import { ListSalesQuery, SaleResponse, SavedSaleResponse } from '../dto/sale.dto';
import { SalesService } from '../services/sales.service';

/** Recorded sales (APIEndpoint §15). The service checks farm and unit access through the batch. */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  @Capability('sale.view')
  @ApiOperation({ summary: 'Sales, newest first; cancelled ones too (M-83)' })
  @ApiResponse({ status: 200, type: [SaleResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListSalesQuery): Promise<Envelope<unknown>> {
    const page = await this.sales.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Get(':saleId')
  @Capability('sale.view')
  @ApiOperation({ summary: 'One sale' })
  @ApiResponse({ status: 200, type: SaleResponse })
  get(@Ctx() ctx: RequestContext, @Param('saleId', IdParamPipe) saleId: string): Promise<SaleResponse> {
    return this.sales.get(ctx, saleId);
  }

  @Post(':saleId/cancel')
  @HttpCode(200)
  @Capability('sale.cancel')
  @ApiOperation({
    summary: 'Cancel a wrong sale, with a reason (OWNER, ACCOUNTANT)',
    description:
      'The animals are back in the batch. The payment received with the sale is cancelled too; other ' +
      'payments become an advance. 410 BATCH_CLOSED once the batch is locked.',
  })
  @ApiResponse({ status: 200, type: SavedSaleResponse })
  cancel(
    @Ctx() ctx: RequestContext,
    @Param('saleId', IdParamPipe) saleId: string,
    @Body() dto: CancelDto,
  ): Promise<SavedSaleResponse> {
    return this.sales.cancel(ctx, saleId, dto.reason);
  }
}
