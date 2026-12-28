import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { BatchLedgerService, type BatchRow } from '../../batches';
import { type Day, mergeDay } from '../domain/daily-record.rules';
import { DailyRecordsRepository, type EntryRow } from '../repositories/daily-records.repository';

/** Entries that wait for approval or were rejected change nothing (BR-05). */
export const counts = (e: Pick<EntryRow, 'lateApprovalStatus'>): boolean =>
  e.lateApprovalStatus === null || e.lateApprovalStatus === 'APPROVED';

/** Keeps the merged day and the batch figures in step with the entries. */
@Injectable()
export class DayService {
  constructor(
    private readonly records: DailyRecordsRepository,
    private readonly ledger: BatchLedgerService,
  ) {}

  /** After any entry write, in the same transaction and under the batch lock. */
  async rebuild(
    tx: TxClient,
    tenantId: string,
    batch: BatchRow,
    date: string,
  ): Promise<{ readonly day: Day; readonly population: number }> {
    const entries = (await this.records.ofDays(tx, tenantId, batch.id, [date])).filter(counts);
    const names = await this.records.names(
      tx,
      entries.map((e) => e.enteredBy),
    );
    const day = mergeDay(
      entries.map((e) => ({
        ...e.data,
        feedKg: e.feedKg,
        deviceId: e.deviceId,
        authorName: names.get(e.enteredBy) ?? null,
      })),
    );
    await this.records.saveDay(tx, tenantId, batch.id, date, day);
    const kpis = await this.ledger.settle(tx, tenantId, batch);
    return { day, population: kpis.population };
  }
}
