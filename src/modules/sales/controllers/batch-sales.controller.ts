import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { warningMessage } from '../../../shared';
import { CreateSaleDto, SalePreflightDto, SalePreflightResponse, SavedSaleResponse } from '../dto/sale.dto';
import { SalesService } from '../services/sales.service';
import { saleEnvelope } from './sale.envelope';

/** Selling from a batch (APIEndpoint §15). */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'batchId', kind: 'batch' })
@Controller('batches/:batchId/sales')
export class BatchSalesController {
  constructor(private readonly sales: SalesService) {}

  @Post('preflight')
  @HttpCode(200)
  @Capability('sale.create')
  @ApiOperation({
    summary: 'Check withdrawal periods and the population before the sale form (FR-SAL-07, M-82)',
    description: 'Saves nothing. A running withdrawal period raises the alert WITHDRAWAL_CONFLICT.',
  })
  @ApiResponse({ status: 200, type: SalePreflightResponse })
  async preflight(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: SalePreflightDto,
  ): Promise<Envelope<SalePreflightResponse>> {
    const result = await this.sales.preflight(ctx, batchId, dto);
    const code = 'WITHDRAWAL_NOT_VERIFIED';
    const warnings = result.withdrawal?.needsVetConfirmation
      ? [{ code, message: warningMessage(code, ctx.lang) } as const]
      : [];
    return new Envelope(result, undefined, warnings);
  }

  @Post()
  @Capability('sale.create')
  @ApiOperation({
    summary: 'Record a sale or harvest (OWNER, MANAGER, ACCOUNTANT; M-81, W-39)',
    description:
      'The amount is the settlement weight or the number of pieces × price, less the deductions. Animals ' +
      'leave the batch: 422 POPULATION_EXCEEDED for more than there are. Within an approved withdrawal ' +
      'period 422 WITHDRAWAL_PERIOD_ACTIVE, unless the owner gives a reason in withdrawalOverride. With ' +
      'medicines without approved data, withdrawalUnverifiedConfirmed is needed.',
  })
  @ApiResponse({ status: 201, type: SavedSaleResponse })
  async create(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Body() dto: CreateSaleDto,
  ): Promise<Envelope<SavedSaleResponse>> {
    return saleEnvelope(ctx, await this.sales.create(ctx, batchId, dto));
  }
}
