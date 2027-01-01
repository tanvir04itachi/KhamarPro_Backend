import { Injectable } from '@nestjs/common';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { assertRecordable, assertTotals, unitsLeft } from '../domain/batch.rules';
import { FEED_DAYS_WINDOW, lateEntry } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { type BatchKpis } from '../domain/batch-kpis';
import { type BatchPresence, type Removal, type SoldAnimals } from '../domain/batch-presence';
import { assertRecordDate, backdateWindowDays, writtenOn } from '../domain/record-date';
import { BatchKpiRepository, type ClosingCost } from '../repositories/batch-kpi.repository';
import { type BatchRow, BatchesRepository } from '../repositories/batches.repository';
import { BatchKpiService } from './batch-kpi.service';

/** How other modules write against a batch. Every method runs in the caller's transaction. */
@Injectable()
export class BatchLedgerService {
  constructor(
    private readonly batches: BatchesRepository,
    private readonly repository: BatchKpiRepository,
    private readonly kpis: BatchKpiService,
  ) {}

  async find(tx: TxClient, tenantId: string, batchId: string): Promise<BatchRow> {
    const batch = await this.batches.find(tx, tenantId, batchId);
    if (!batch) throw new DomainError('NOT_FOUND');
    return batch;
  }

  /** For a job: the batch may have been deleted since. */
  findOrNull(tx: TxClient, tenantId: string, batchId: string): Promise<BatchRow | null> {
    return this.batches.find(tx, tenantId, batchId);
  }

  /** Locks the batch. Take this lock before reading anything that decides a write. */
  async lock(tx: TxClient, tenantId: string, batchId: string): Promise<BatchRow> {
    const batch = await this.batches.getForUpdate(tx, tenantId, batchId);
    if (!batch) throw new DomainError('NOT_FOUND');
    return batch;
  }

  /** 410 BATCH_CLOSED unless the batch runs or is in its grace period. */
  assertRecordable(batch: BatchRow, now: Date): void {
    assertRecordable(batch, now);
  }

  /**
   * The day of a weighing or a treatment: from placement to today, or to the closing day. Beyond the
   * back-date window only who approves late entries may add one (BR-05).
   */
  async assertDay(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    batch: BatchRow,
    record: { readonly date: string; readonly field: string; readonly clientCreatedAt: Date | null },
    now: Date,
  ): Promise<void> {
    const { field } = record;
    const date = LocalDate.parse(record.date);
    assertRecordDate(date, LocalDate.parse(batch.data.startDate), dhakaDate(batch.closedAt ?? now), field);
    if (ctx.capabilities.has('daily.approve_late')) return;
    const windowDays = backdateWindowDays(await this.batches.tenantSettings(tx, tenantId));
    if (lateEntry(date, writtenOn(record.clientCreatedAt, now), windowDays).needsApproval) {
      throw new DomainError('BACKDATE_WINDOW_EXCEEDED', [{ field, issue: 'needsManager', windowDays }]);
    }
  }

  async figures(tx: TxClient, tenantId: string, batch: BatchRow): Promise<BatchKpis> {
    const totals = await this.repository.totals(tx, tenantId, [batch.id]);
    return this.kpis.compute(batch, totals.get(batch.id));
  }

  /**
   * After the records of a locked batch changed: checks the population (BR-01, INV-01) and stores the
   * new figures. A closed batch must stay empty (BR-02).
   */
  async settle(tx: TxClient, tenantId: string, batch: BatchRow): Promise<BatchKpis> {
    await this.repository.lockFigures(tx, tenantId, [batch.id]);
    const totals = (await this.repository.totals(tx, tenantId, [batch.id])).get(batch.id);
    // Before the figures: the formulas refuse a negative population.
    if (totals) assertTotals(totals, unitsLeft(batch.data.initialQty, totals));
    const kpis = this.kpis.compute(batch, totals);
    if (batch.status === 'CLOSED' && kpis.population > 0) {
      throw new DomainError('BATCH_HAS_POPULATION', [
        { field: 'population', issue: 'notAccountedFor', remaining: kpis.population },
      ]);
    }
    await this.kpis.store(tx, tenantId, batch.id, kpis);
    return kpis;
  }

  /** After a cost of these batches changed that is not one of their own records: goods, or an expense. */
  async costsChanged(tx: TxClient, tenantId: string, batchIds: readonly string[]): Promise<void> {
    if (batchIds.length === 0) return;
    await this.repository.lockFigures(tx, tenantId, batchIds);
    const totals = await this.repository.totals(tx, tenantId, batchIds);
    for (const id of batchIds) {
      const batch = await this.batches.find(tx, tenantId, id);
      if (!batch) continue;
      const { costToDate } = this.kpis.compute(batch, totals.get(id));
      await this.repository.saveCost(tx, tenantId, id, costToDate);
      await this.kpis.requestRefresh(tx, tenantId, id);
    }
  }

  /** The costs on the day it was closed; null while it runs, or when it was closed before B30. */
  closingCost(tx: TxClient, tenantId: string, batchId: string): Promise<ClosingCost | null> {
    return this.repository.closingCost(tx, tenantId, batchId);
  }

  /** After the common costs were shared: a batch closed just now keeps its share of that day. */
  keepClosingOverhead(tx: TxClient, tenantId: string, batchId: string): Promise<void> {
    return this.repository.addClosingOverhead(tx, tenantId, batchId);
  }

  /** What the daily records and the sales took out of a batch. */
  removals(tx: TxClient, tenantId: string, batchId: string): Promise<Removal[]> {
    return this.repository.removals(tx, tenantId, batchId);
  }

  /** The animals sold from a batch, sale by sale. */
  sold(tx: TxClient, tenantId: string, batchId: string): Promise<SoldAnimals[]> {
    return this.repository.sold(tx, tenantId, batchId);
  }

  /** The batches that stood on a farm on some day between `from` and `to`. */
  async onFarm(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<BatchPresence[]> {
    return this.batches.onFarm(tx, tenantId, farmId, from, to);
  }

  /** Per running batch of a farm: the average of its last 3 recorded days (FR-INV-04). */
  dailyFeedKg(tx: TxClient, tenantId: string, farmId: string): Promise<string[]> {
    return this.batches.dailyFeedKg(tx, tenantId, farmId, FEED_DAYS_WINDOW);
  }

  /** After something an alert may be about changed, but no figure of the batch (`settle` does it itself). */
  requestAlerts(tx: TxClient, tenantId: string, batchId: string): Promise<void> {
    return this.kpis.requestAlerts(tx, tenantId, batchId);
  }

  runningIds(tx: TxClient, tenantId: string): Promise<string[]> {
    return this.batches.runningIds(tx, tenantId);
  }

  tenantSettings(tx: TxClient, tenantId: string): Promise<unknown> {
    return this.batches.tenantSettings(tx, tenantId);
  }
}
