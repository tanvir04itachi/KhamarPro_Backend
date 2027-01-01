import { Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { toDecimal, toFixedString } from '../../../shared/money';
import { BatchLedgerService } from '../../batches';
import { tenantOf } from '../../payments';
import { type CostOf, markupOf, profitOf, sinceClosing } from '../domain/profit';
import {
  BatchProfitResponse,
  CreditMarkupResponse,
  ProfitProjectionResponse,
  type ProfitQuery,
  SinceClosingResponse,
} from '../dto/profit.dto';
import { ProfitRepository } from '../repositories/profit.repository';

/** Class instances: @FinanceField() is read from the class. */
const view = <T extends object>(type: new () => T, values: T | null): T | null =>
  values && Object.assign(new type(), values);

/** What a batch earned (FR-FIN-03, AC-02; M-89, W-45). */
@Injectable()
export class ProfitService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly ledger: BatchLedgerService,
    private readonly repository: ProfitRepository,
  ) {}

  async get(ctx: RequestContext, batchId: string, query: ProfitQuery): Promise<BatchProfitResponse> {
    const tenantId = tenantOf(ctx);
    const mode = query.mode ?? 'FULL';
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, batchId);
      const figures = await this.ledger.figures(tx, tenantId, batch);
      const costs = await this.repository.costs(tx, tenantId, batchId);
      const goods = await this.repository.creditGoods(tx, tenantId, batchId);
      const closing = await this.ledger.closingCost(tx, tenantId, batchId);
      const { data } = batch;
      const running = batch.status !== 'CLOSED';
      const placed = {
        animals: toFixedString(toDecimal(data.unitCost).times(data.initialQty), 2),
        // The API takes only these categories.
        extra: data.extraCosts as readonly CostOf[],
        speciesGroup: batch.speciesGroup,
      };
      const profit = profitOf(mode, { ...placed, ...costs }, figures, running, query.pricePerKg ?? null);
      return Object.assign(new BatchProfitResponse(), {
        batchId: batch.id,
        batchCode: batch.code,
        batchName: data.name,
        status: batch.status,
        asOf: figures.asOf,
        mode,
        estimated: running,
        ...profit,
        liveWeightSoldKg: figures.soldWeightKg,
        unitsSold: figures.soldUnits,
        fcr: figures.fcr,
        livabilityPct: figures.livabilityPct,
        epef: figures.epef,
        dealerCreditMarkup: view(CreditMarkupResponse, markupOf(goods)),
        projection: view(ProfitProjectionResponse, profit.projection),
        sinceClosing: view(SinceClosingResponse, closing && sinceClosing(closing, figures)),
      });
    });
  }
}
