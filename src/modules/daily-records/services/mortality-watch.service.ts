import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { LocalDate } from '../../../shared/money';
import { AlertThresholdsService, spikeRuleOf } from '../../alert-thresholds';
import { BatchLedgerService, type BatchRow, spikeOn } from '../../batches';
import { type AlertRule } from '../../catalog';
import { DailyRecordsRepository } from '../repositories/daily-records.repository';

/** Tells who saves an entry at once what the alert will tell everybody (warning MORTALITY_HIGH). */
@Injectable()
export class MortalityWatchService {
  constructor(
    private readonly thresholds: AlertThresholdsService,
    private readonly records: DailyRecordsRepository,
    private readonly ledger: BatchLedgerService,
  ) {}

  /** Read these before opening the transaction. */
  rules(): Promise<AlertRule[]> {
    return this.thresholds.rules();
  }

  async isHigh(
    tx: TxClient,
    rules: readonly AlertRule[],
    tenantId: string,
    batch: BatchRow,
    recordDate: string,
  ): Promise<boolean> {
    const place = { tenantId, farmId: batch.farmId, batch };
    const threshold = (await this.thresholds.at(tx, rules, place)).get('MORTALITY_SPIKE');
    if (!threshold) return false;
    const days = await this.records.deaths(tx, tenantId, batch.id);
    const rule = spikeRuleOf(threshold);
    const sold = await this.ledger.sold(tx, tenantId, batch.id);
    return spikeOn(batch.data.initialQty, days, LocalDate.parse(recordDate), rule, sold) !== null;
  }
}
