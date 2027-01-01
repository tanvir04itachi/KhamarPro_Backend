import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CashBookQuery, CashBookResponse } from '../dto/cash-book.dto';
import { BatchProfitResponse, ProfitQuery } from '../dto/profit.dto';
import { CashBookService } from '../services/cash-book.service';
import { ProfitService } from '../services/profit.service';

/** Profit of a batch (APIEndpoint §16.2). */
@ApiTags('finance')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'batchId', kind: 'batch' })
@Controller('batches/:batchId/profit')
export class BatchProfitController {
  constructor(private readonly profit: ProfitService) {}

  @Get()
  @Capability('finance.view')
  @ApiOperation({
    summary: 'Revenue, costs by category, profit, cost per kg and break-even (FR-FIN-03, AC-02)',
    description: 'For a closed batch also what changed in its costs since it was closed.',
  })
  @ApiResponse({ status: 200, type: BatchProfitResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Query() query: ProfitQuery,
  ): Promise<BatchProfitResponse> {
    return this.profit.get(ctx, batchId, query);
  }
}

/** The cash book (APIEndpoint §16.3). The service checks the farm access. */
@ApiTags('finance')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('cashbook')
export class CashBookController {
  constructor(private readonly cashBook: CashBookService) {}

  @Get()
  @Capability('finance.view')
  @ApiOperation({
    summary: 'Money in and out of a farm with the running balance, per day and account (FR-FIN-06)',
    description:
      'Payments of buyers and to suppliers, expenses, animals of batches funded with cash, and generator ' +
      'fuel. Without what was cancelled.',
  })
  @ApiResponse({ status: 200, type: CashBookResponse })
  get(@Ctx() ctx: RequestContext, @Query() query: CashBookQuery): Promise<CashBookResponse> {
    return this.cashBook.get(ctx, query);
  }
}
