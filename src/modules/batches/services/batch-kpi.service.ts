import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { placementCost } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type BatchTotals } from '../domain/batch.rules';
import { type BatchKpis, computeKpis } from '../domain/batch-kpis';
import { BatchFinanceKpis, BatchKpiResponse } from '../dto/batch-kpi.response';
import { BatchKpiRepository } from '../repositories/batch-kpi.repository';
import { type BatchRow, BatchesRepository } from '../repositories/batches.repository';

/** The figures of a batch (FR-BAT-08; wireframes M-32, W-16). */
@Injectable()
export class BatchKpiService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly batches: BatchesRepository,
    private readonly repository: BatchKpiRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(ctx: RequestContext, batchId: string): Promise<BatchKpiResponse> {
    const tenantId = ctx.tenantId;
    if (!tenantId) throw new DomainError('NOT_FOUND');
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.batches.find(tx, tenantId, batchId);
      if (!batch) throw new DomainError('NOT_FOUND');
      const totals = await this.repository.totals(tx, tenantId, [batchId]);
      return kpiView(this.compute(batch, totals.get(batchId)));
    });
  }

  /** Figures of several batches at once, so a list makes one query for them. */
  async forBatches(
    tx: TxClient,
    tenantId: string,
    batches: readonly BatchRow[],
  ): Promise<ReadonlyMap<string, BatchKpis>> {
    if (batches.length === 0) return new Map();
    const totals = await this.repository.totals(
      tx,
      tenantId,
      batches.map((b) => b.id),
    );
    return new Map(batches.map((b) => [b.id, this.compute(b, totals.get(b.id))]));
  }

  /** Recomputes and stores the figures after a write, in the same transaction. */
  async refresh(tx: TxClient, tenantId: string, batch: BatchRow): Promise<BatchKpis> {
    const totals = await this.repository.totals(tx, tenantId, [batch.id]);
    const kpis = this.compute(batch, totals.get(batch.id));
    await this.repository.save(tx, tenantId, batch.id, kpis);
    return kpis;
  }

  /** The age stops on the closing day. */
  compute(batch: BatchRow, totals: BatchTotals | undefined): BatchKpis {
    const { data } = batch;
    const sample = totals?.latestSample;
    return computeKpis({
      group: batch.speciesGroup,
      startDate: LocalDate.parse(data.startDate),
      asOf: dhakaDate(batch.closedAt ?? this.clock.now()),
      closed: batch.status === 'CLOSED',
      initialQty: data.initialQty,
      totals: totals ?? { mortality: 0, culls: 0, lost: 0, sold: 0, feedKg: '0.000' },
      // Sales and later costs are not recorded yet.
      soldWeightKg: '0',
      initialAvgWeightKg: data.initialAvgWeightKg,
      latestAvgWeightKg: sample?.avgWeightKg ?? null,
      latestSampleDate: sample ? LocalDate.parse(sample.sampleDate) : null,
      costToDate: toFixedString(
        placementCost(
          data.initialQty,
          data.unitCost,
          data.extraCosts.map((c) => c.amount),
        ),
        2,
      ),
      template: batch.template,
    });
  }
}

export function kpiView(kpis: BatchKpis): BatchKpiResponse {
  const { costToDate, ...figures } = kpis;
  const finance = Object.assign(new BatchFinanceKpis(), {
    costToDate,
    projectedProfit: null,
    breakEvenPricePerKg: null,
  });
  return Object.assign(new BatchKpiResponse(), figures, { feedDaysRemaining: null, finance });
}
