import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { LocalDate } from '../../../shared/money';
import { BatchLedgerService, type BatchRow } from '../../batches';
import { type BatchFacts } from '../domain/batch-facts';

const toColumn = (date: LocalDate): Date => new Date(`${date.toString()}T00:00:00Z`);
const fromColumn = (date: Date): LocalDate => LocalDate.parse(date.toISOString().slice(0, 10));
const TASKS_AHEAD_DAYS = 31;

/** What the evaluators need, read from the tables of the other modules. Only reads. */
@Injectable()
export class AlertFactsRepository {
  constructor(private readonly ledger: BatchLedgerService) {}

  async ofBatch(db: TxClient, tenantId: string, batch: BatchRow, today: LocalDate): Promise<BatchFacts> {
    const where = { tenantId, batchId: batch.id };
    const days = await db.dailyRecord.findMany({
      where: { ...where, entryCount: { gt: 0 } },
      orderBy: { recordDate: 'asc' },
      select: { recordDate: true, mortality: true, culls: true, feedKg: true },
    });
    // As in the figures of the batch: of a day that was weighed twice, the sample that was saved last.
    const sample = await db.sample.findFirst({
      where,
      orderBy: [{ sampleDate: 'desc' }, { syncSeq: 'desc' }],
      select: { id: true, sampleDate: true, avgWeightKg: true },
    });
    const tasks = await db.scheduleTask.findMany({
      where: { ...where, status: 'PENDING', dueDate: { lte: toColumn(today.addDays(TASKS_AHEAD_DAYS)) } },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      select: { id: true, itemKey: true, kind: true, nameBn: true, nameEn: true, dueDate: true },
    });
    const suspicion = await db.healthEvent.findFirst({
      where: { ...where, type: 'DISEASE', notifiableSuspected: true, cancelledAt: null },
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
      select: { id: true, eventDate: true },
    });
    const blocked = await db.healthEvent.aggregate({
      where: { ...where, cancelledAt: null, withdrawalVerified: true },
      _max: { withdrawalUntil: true },
    });
    const { withdrawalUntil } = blocked._max;
    return {
      today,
      startDate: LocalDate.parse(batch.data.startDate),
      initialQty: batch.data.initialQty,
      initialAvgWeightKg: batch.data.initialAvgWeightKg,
      group: batch.speciesGroup,
      curves: batch.template?.curves ?? [],
      days: days.map(({ recordDate, feedKg, ...d }) => ({
        ...d,
        date: fromColumn(recordDate),
        feedKg: feedKg.toFixed(3),
      })),
      sold: await this.ledger.sold(db, tenantId, batch.id),
      sample: sample && {
        id: sample.id,
        date: fromColumn(sample.sampleDate),
        avgWeightKg: sample.avgWeightKg.toFixed(),
      },
      tasks: tasks.map((t) => ({ ...t, dueDate: fromColumn(t.dueDate) })),
      suspicion: suspicion && { eventId: suspicion.id, date: fromColumn(suspicion.eventDate) },
      withdrawalBlockedUntil: withdrawalUntil && fromColumn(withdrawalUntil),
    };
  }

  /** Whether somebody wrote something for the day; an entry that waits for approval is one. */
  async hasEntry(db: TxClient, tenantId: string, batchId: string, day: LocalDate): Promise<boolean> {
    const entry = await db.dailyRecordEntry.findFirst({
      where: {
        tenantId,
        batchId,
        recordDate: toColumn(day),
        OR: [{ lateApprovalStatus: null }, { lateApprovalStatus: { not: 'REJECTED' } }],
      },
      select: { id: true },
    });
    return entry !== null;
  }
}
