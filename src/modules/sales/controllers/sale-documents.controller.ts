import { Controller, Get, Inject, Param, Query, Res } from '@nestjs/common';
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
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { tenantOf } from '../../payments';
import { memoOf } from '../documents/memo.document';
import { SalesRepository } from '../repositories/sales.repository';
import { SalesService } from '../services/sales.service';

/** The memo of a sale (APIEndpoint §15.3). */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('sales')
export class SaleDocumentsController {
  constructor(
    private readonly sales: SalesService,
    private readonly repository: SalesRepository,
    private readonly farms: FarmDirectoryService,
    private readonly db: TenantPrismaService,
    private readonly documents: DocumentsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get(':saleId/memo.:format')
  @Capability('sale.view', 'finance.view')
  @ApiOperation({
    summary: 'Sales memo to print, in Bangla (FR-SAL-05; M-84, W-40)',
    description: 'It is about money, so it also needs finance.view.',
  })
  @ApiDocument()
  async memo(
    @Ctx() ctx: RequestContext,
    @Param('saleId', IdParamPipe) id: string,
    @Param('format', DocumentFormatPipe) format: DocumentFormat,
    @Query() query: PrintQuery,
    @Res() res: Response,
  ): Promise<void> {
    await this.documents.send(res, format, query, `memo-${documentNumber(id)}`, async (f) => {
      const tenantId = tenantOf(ctx);
      const sale = await this.sales.get(ctx, id);
      const today = dhakaDate(this.clock.now()).toString();
      return this.db.run(toDbContext(ctx), async (tx) => {
        const details = await this.repository.memoDetails(tx, tenantId, id);
        if (!details) throw new DomainError('NOT_FOUND');
        return memoOf(f, await this.farms.letterhead(tx, tenantId, sale.farmId, f), sale, details, today);
      });
    });
  }
}
