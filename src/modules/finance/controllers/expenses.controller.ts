import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CancelDto } from '../../payments';
import {
  AllocationRuleResponse,
  CreateExpenseDto,
  ExpenseDetailResponse,
  ExpensePreviewResponse,
  ListExpensesQuery,
  PreviewExpenseDto,
  UpdateAllocationRulesDto,
} from '../dto/expense.dto';
import { ExpensesService } from '../services/expenses.service';

/** Expenses (APIEndpoint §16; M-87, W-43). The service checks the farm access. */
@ApiTags('finance')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @Capability('expense.view')
  @ApiOperation({ summary: 'Expenses, newest day first; cancelled ones too' })
  @ApiResponse({ status: 200, type: [ExpenseDetailResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListExpensesQuery): Promise<Envelope<unknown>> {
    const page = await this.expenses.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('expense.manage')
  @ApiOperation({
    summary: 'Record what was spent (OWNER, MANAGER, ACCOUNTANT; FR-FIN-01)',
    description:
      'With a batch it is a cost of that batch. Without one it is shared by the batches of the farm or unit, ' +
      'day by day over its period. Fuel of a power cut is shared from its own record, goods come from the ' +
      'stock: neither is an expense here.',
  })
  @ApiResponse({ status: 201, type: ExpenseDetailResponse })
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateExpenseDto): Promise<ExpenseDetailResponse> {
    return this.expenses.create(ctx, dto);
  }

  @Post('preview')
  @HttpCode(200)
  @Capability('expense.manage')
  @ApiOperation({ summary: 'How a cost would be shared up to today; nothing is saved (FR-FIN-02)' })
  @ApiResponse({ status: 200, type: ExpensePreviewResponse })
  preview(@Ctx() ctx: RequestContext, @Body() dto: PreviewExpenseDto): Promise<ExpensePreviewResponse> {
    return this.expenses.preview(ctx, dto);
  }

  @Get(':expenseId')
  @Capability('expense.view')
  @ApiOperation({ summary: 'One expense with its shares' })
  @ApiResponse({ status: 200, type: ExpenseDetailResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('expenseId', IdParamPipe) expenseId: string,
  ): Promise<ExpenseDetailResponse> {
    return this.expenses.get(ctx, expenseId);
  }

  @Post(':expenseId/cancel')
  @HttpCode(200)
  @Capability('expense.delete')
  @ApiOperation({ summary: 'Cancel a wrong expense, with a reason (OWNER, ACCOUNTANT); then enter it again' })
  @ApiResponse({ status: 200, type: ExpenseDetailResponse })
  cancel(
    @Ctx() ctx: RequestContext,
    @Param('expenseId', IdParamPipe) expenseId: string,
    @Body() dto: CancelDto,
  ): Promise<ExpenseDetailResponse> {
    return this.expenses.cancel(ctx, expenseId, dto.reason);
  }
}

/** How common costs are shared (FR-FIN-02). */
@ApiTags('finance')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('allocation-rules')
export class AllocationRulesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @Capability('expense.view')
  @ApiOperation({ summary: 'The rule of every category' })
  @ApiResponse({ status: 200, type: [AllocationRuleResponse] })
  list(@Ctx() ctx: RequestContext): Promise<AllocationRuleResponse[]> {
    return this.expenses.rules(ctx);
  }

  @Put()
  @Capability('allocation_rule.manage')
  @ApiOperation({ summary: 'Choose rules (OWNER); they count for expenses recorded from now on' })
  @ApiResponse({ status: 200, type: [AllocationRuleResponse] })
  update(
    @Ctx() ctx: RequestContext,
    @Body() dto: UpdateAllocationRulesDto,
  ): Promise<AllocationRuleResponse[]> {
    return this.expenses.chooseRules(ctx, dto);
  }
}
