import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';

import { Capability, Ctx, FarmScope, type RequestContext, toDbContext } from '../../../common/auth';
import { type Formatter } from '../../../common/i18n/format';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import {
  ApiDocument,
  type DocumentFormat,
  DocumentFormatPipe,
  DocumentsService,
  type PrintDocument,
} from '../../../integrations/pdf';
import { BatchLedgerService } from '../../batches';
import { FarmDirectoryService } from '../../farms';
import { tenantOf } from '../../payments';
import { cashBookPageOf } from '../documents/cash-book.document';
import { profitPageOf } from '../documents/profit.document';
import { CashBookPrintQuery } from '../dto/cash-book.dto';
import { ProfitPrintQuery } from '../dto/profit.dto';
import { CashBookService } from '../services/cash-book.service';
import { ProfitService } from '../services/profit.service';

/** The profit of a batch and the cash book on paper (APIEndpoint §16.4). */
@ApiTags('finance')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller()
export class FinanceDocumentsController {
  constructor(
    private readonly profits: ProfitService,
    private readonly cashBooks: CashBookService,
    private readonly ledger: BatchLedgerService,
    private readonly farms: FarmDirectoryService,
    private readonly db: TenantPrismaService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('batches/:batchId/profit.:format')
  @FarmScope({ param: 'batchId', kind: 'batch' })
  @Capability('finance.view')
  @ApiOperation({ summary: 'Profit of a batch to print (FR-FIN-03; W-45)' })
  @ApiDocument()
  async profit(
    @Ctx() ctx: RequestContext,
    @Param('batchId', IdParamPipe) batchId: string,
    @Param('format', DocumentFormatPipe) format: DocumentFormat,
    @Query() query: ProfitPrintQuery,
    @Res() res: Response,
  ): Promise<void> {
    await this.documents.send(res, format, query, 'profit', async (f) => {
      const profit = await this.profits.get(ctx, batchId, query);
      const from = await this.letterhead(
        ctx,
        f,
        async (tx, tenantId) => (await this.ledger.find(tx, tenantId, batchId)).farmId,
      );
      return profitPageOf(f, from, profit);
    });
  }

  @Get('cashbook.:format')
  @Capability('finance.view')
  @ApiOperation({ summary: 'The cash book to print (FR-FIN-06; W-46)' })
  @ApiDocument()
  async cashBook(
    @Ctx() ctx: RequestContext,
    @Param('format', DocumentFormatPipe) format: DocumentFormat,
    @Query() query: CashBookPrintQuery,
    @Res() res: Response,
  ): Promise<void> {
    await this.documents.send(res, format, query, 'cashbook', async (f) => {
      const book = await this.cashBooks.get(ctx, query);
      return cashBookPageOf(f, await this.letterhead(ctx, f, () => Promise.resolve(book.farmId)), book);
    });
  }

  private letterhead(
    ctx: RequestContext,
    f: Formatter,
    farmOf: (tx: TxClient, tenantId: string) => Promise<string>,
  ): Promise<PrintDocument['from']> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) =>
      this.farms.letterhead(tx, tenantId, await farmOf(tx, tenantId), f),
    );
  }
}
