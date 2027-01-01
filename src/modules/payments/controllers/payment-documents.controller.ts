import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';

import { Capability, Ctx, type RequestContext, toDbContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import {
  ApiDocument,
  type DocumentFormat,
  DocumentFormatPipe,
  documentNumber,
  DocumentsService,
  PrintQuery,
} from '../../../integrations/pdf';
import { FarmDirectoryService } from '../../farms';
import { receiptOf } from '../documents/receipt.document';
import { tenantOf } from '../domain/tenant-of';
import { PaymentsService } from '../services/payments.service';

/** The receipt of a payment (APIEndpoint §15.3). */
@ApiTags('payments')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('payments')
export class PaymentDocumentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly farms: FarmDirectoryService,
    private readonly db: TenantPrismaService,
    private readonly documents: DocumentsService,
  ) {}

  @Get(':paymentId/receipt.:format')
  @Capability('finance.view')
  @ApiOperation({ summary: 'Receipt to print, for money in and out (FR-SAL-06; M-86, W-42)' })
  @ApiDocument()
  async receipt(
    @Ctx() ctx: RequestContext,
    @Param('paymentId', IdParamPipe) id: string,
    @Param('format', DocumentFormatPipe) format: DocumentFormat,
    @Query() query: PrintQuery,
    @Res() res: Response,
  ): Promise<void> {
    await this.documents.send(res, format, query, `receipt-${documentNumber(id)}`, async (f) => {
      const payment = await this.payments.get(ctx, id);
      const from = await this.db.run(toDbContext(ctx), (tx) =>
        this.farms.letterhead(tx, tenantOf(ctx), payment.farmId, f),
      );
      return receiptOf(f, from, payment);
    });
  }
}
