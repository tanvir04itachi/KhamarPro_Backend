import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { FEED_DAYS_WINDOW, feedDaysRemaining, placementCost } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, sum, toFixedString } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type BatchTotals } from '../domain/batch.rules';
import { type BatchKpis, computeKpis } from '../domain/batch-kpis';
import { BatchFinanceKpis, BatchKpiResponse } from '../dto/batch-kpi.response';
import { BatchKpiRepository } from '../repositories/batch-kpi.repository';
import { type BatchRow, BatchesRepository } from '../repositories/batches.repository';

/** Changes of a batch within this time make one refresh job. */
const REFRESH_DELAY_MS = 10_000;
/** The same for the alerts, which have to be there within 30 seconds (AC-08). */
const ALERT_DELAY_MS = 2_000;

/** The figures of a batch (FR-BAT-08; wireframes M-32, W-16). */
@Injectable()
export class BatchKpiService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly batches: BatchesRepository,
    private readonly repository: BatchKpiRepository,
    private readonly outbox: OutboxService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(ctx: RequestContext, batchId: string): Promise<BatchKpiResponse> {
    const tenantId = ctx.tenantId;
    if (!tenantId) throw new DomainError('NOT_FOUND');
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.batches.find(tx, tenantId, batchId);
      if (!batch) throw new DomainError('NOT_FOUND');
      const totals = await this.repository.totals(tx, tenantId, [batchId]);
      const days = batch.status === 'ACTIVE' ? await this.feedDays(tx, tenantId, batch.farmId) : null;
      return kpiView(this.compute(batch, totals.get(batchId)), days);
    });
  }

  /**
   * How long the feed in store lasts for all batches of the farm together: they eat from the same store.
   * Only when asked for one batch; a device works it out itself (SyncProtocol §7).
   */
  private async feedDays(tx: TxClient, tenantId: string, farmId: string): Promise<string | null> {
    const onHand = await this.repository.feedOnHandKg(tx, tenantId, farmId);
    if (onHand === null) return null;
    const daily = await this.batches.dailyFeedKg(tx, tenantId, farmId, FEED_DAYS_WINDOW);
    const days = feedDaysRemaining(onHand.startsWith('-') ? 0 : onHand, [sum(daily)]);
    return days && toFixedString(days, 1);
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
    await this.repository.lockFigures(tx, tenantId, [batch.id]);
    const totals = await this.repository.totals(tx, tenantId, [batch.id]);
    const kpis = this.compute(batch, totals.get(batch.id));
    await this.store(tx, tenantId, batch.id, kpis);
    return kpis;
  }

  /** Stores figures that were computed under the lock of `lockFigures`. */
  async store(tx: TxClient, tenantId: string, batchId: string, kpis: BatchKpis): Promise<void> {
    await this.repository.save(tx, tenantId, batchId, kpis);
    await this.requestRefresh(tx, tenantId, batchId);
    await this.requestAlerts(tx, tenantId, batchId);
    // Its animals or days may have changed, and with them what every batch of the farm carries.
    await this.outbox.enqueue(
      tx,
      'expense-allocation',
      { kind: 'BATCH', tenantId, batchId },
      { jobId: `expense:batch:${batchId}`, delayMs: REFRESH_DELAY_MS },
    );
  }

  /** Has the alerts of the batch checked after the transaction. */
  async requestAlerts(tx: TxClient, tenantId: string, batchId: string): Promise<void> {
    await this.outbox.enqueue(
      tx,
      'alert-eval',
      { kind: 'BATCH', tenantId, batchId },
      { jobId: `alert:batch:${batchId}`, delayMs: ALERT_DELAY_MS },
    );
  }

  /** Has the figures computed once more after the transaction, together with other changes of these seconds. */
  async requestRefresh(tx: TxClient, tenantId: string, batchId: string): Promise<void> {
    await this.outbox.enqueue(
      tx,
      'kpi-refresh',
      { tenantId, batchId },
      { jobId: `kpi:${batchId}`, delayMs: REFRESH_DELAY_MS },
    );
  }

  /**
   * The `kpi-refresh` job. Writes only what differs, so the devices do not get the same row twice. The
   * lock comes first: whoever changes the batch takes it before storing the figures, so the batch read
   * after it is the latest, or its writer stores newer figures next.
   */
  async refreshStored(tenantId: string, batchId: string): Promise<void> {
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      await this.repository.lockFigures(tx, tenantId, [batchId]);
      const batch = await this.batches.find(tx, tenantId, batchId);
      if (!batch) return;
      const totals = await this.repository.totals(tx, tenantId, [batchId]);
      const kpis = this.compute(batch, totals.get(batchId));
      if (await this.repository.differs(tx, tenantId, batchId, kpis)) {
        await this.repository.save(tx, tenantId, batchId, kpis);
      }
    });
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
      totals: totals ?? {
        mortality: 0,
        culls: 0,
        lost: 0,
        sold: 0,
        feedKg: '0.000',
        feedCost: '0.00',
        healthCost: '0.00',
        expenseCost: '0.00',
        overheadCost: '0.00',
      },
      initialAvgWeightKg: data.initialAvgWeightKg,
      latestAvgWeightKg: sample?.avgWeightKg ?? null,
      latestSampleDate: sample ? LocalDate.parse(sample.sampleDate) : null,
      placementCost: placementCostOf(data),
      template: batch.template,
    });
  }
}

/** Animals and extra costs; also for the profit (B30). */
export const placementCostOf = (data: BatchRow['data']): string =>
  toFixedString(
    placementCost(
      data.initialQty,
      data.unitCost,
      data.extraCosts.map((c) => c.amount),
    ),
    2,
  );

export function kpiView(kpis: BatchKpis, feedDaysRemaining: string | null = null): BatchKpiResponse {
  const {
    costToDate,
    feedCost,
    healthCost,
    expenseCost,
    overheadCost,
    revenue,
    salesDue,
    breakEvenPricePerKg,
    soldWeightKg: _sold,
    liveWeightKg: _live,
    ...figures
  } = kpis;
  const finance = Object.assign(new BatchFinanceKpis(), {
    costToDate,
    feedCost,
    healthCost,
    expenseCost,
    overheadCost,
    revenue,
    salesDue,
    projectedProfit: null,
    breakEvenPricePerKg,
  });
  return Object.assign(new BatchKpiResponse(), figures, { feedDaysRemaining, finance });
}
