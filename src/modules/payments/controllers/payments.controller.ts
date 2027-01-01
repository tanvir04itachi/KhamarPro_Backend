import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CancelDto, CreatePaymentDto, ListPaymentsQuery, PaymentResponse } from '../dto/payment.dto';
import { PaymentsService } from '../services/payments.service';

/** Money received and paid (APIEndpoint §15; M-86, W-42). */
@ApiTags('payments')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @Capability('finance.view')
  @ApiOperation({ summary: 'Payments, newest first; cancelled ones too' })
  @ApiResponse({ status: 200, type: [PaymentResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListPaymentsQuery): Promise<Envelope<unknown>> {
    const page = await this.payments.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('payment.manage')
  @ApiOperation({
    summary: 'Record money of a buyer or to a supplier (OWNER, ACCOUNTANT, MANAGER with finance)',
    description:
      'Settles the sales or purchases of the farm named in allocations, or the oldest debts first. What is ' +
      'left is an advance and settles the next ones.',
  })
  @ApiResponse({ status: 201, type: PaymentResponse })
  create(@Ctx() ctx: RequestContext, @Body() dto: CreatePaymentDto): Promise<PaymentResponse> {
    return this.payments.create(ctx, dto);
  }

  @Get(':paymentId')
  @Capability('finance.view')
  @ApiOperation({ summary: 'One payment and what it settles' })
  @ApiResponse({ status: 200, type: PaymentResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('paymentId', IdParamPipe) paymentId: string,
  ): Promise<PaymentResponse> {
    return this.payments.get(ctx, paymentId);
  }

  @Post(':paymentId/cancel')
  @HttpCode(200)
  @Capability('payment.cancel')
  @ApiOperation({
    summary: 'Cancel a wrong payment, with a reason (OWNER, ACCOUNTANT); what it settled is due again',
  })
  @ApiResponse({ status: 200, type: PaymentResponse })
  cancel(
    @Ctx() ctx: RequestContext,
    @Param('paymentId', IdParamPipe) paymentId: string,
    @Body() dto: CancelDto,
  ): Promise<PaymentResponse> {
    return this.payments.cancel(ctx, paymentId, dto.reason);
  }
}
