import { Injectable } from '@nestjs/common';
import { type Prisma, type TaskStatus } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type BatchScope, inBatchScope } from '../../batches';
import { type FeedRange, inFeedRange } from '../../sync';
import { type PlannedTask, type TaskMove } from '../domain/schedule.rules';

export const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const fromColumn = (date: Date): string => date.toISOString().slice(0, 10);

const WITH_BATCH = {
  batch: { select: { farmId: true, unitId: true, code: true, name: true, status: true } },
} as const;

const toRow = (t: Prisma.ScheduleTaskGetPayload<{ include: typeof WITH_BATCH }>) => ({
  id: t.id,
  batchId: t.batchId,
  itemKey: t.itemKey,
  day: t.day,
  kind: t.kind,
  nameBn: t.nameBn,
  nameEn: t.nameEn,
  note: t.note,
  dueDate: fromColumn(t.dueDate),
  dueUntil: t.dueUntil && fromColumn(t.dueUntil),
  plannedDate: fromColumn(t.plannedDate),
  status: t.status,
  doneAt: t.doneAt,
  doneBy: t.doneBy,
  healthEventId: t.healthEventId,
  skipReason: t.skipReason,
  rescheduleReason: t.rescheduleReason,
  rescheduledAt: t.rescheduledAt,
  rescheduledBy: t.rescheduledBy,
  version: t.version,
  batch: t.batch,
});
export type TaskRow = ReturnType<typeof toRow>;

/** Keyset condition for `ORDER BY due_date, id`. The cursor is client input. */
function laterThan(after: CursorPosition): Prisma.ScheduleTaskWhereInput {
  if (typeof after.key !== 'string' || !LocalDate.tryParse(after.key) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  const dueDate = toColumn(after.key);
  return { OR: [{ dueDate: { gt: dueDate } }, { dueDate, id: { gt: after.id } }] };
}

/** schedule_task access. Runs in the caller's RLS context. */
@Injectable()
export class ScheduleTasksRepository {
  /** Tasks that are there already stay as they are. */
  async add(
    db: TxClient,
    tenantId: string,
    batchId: string,
    tasks: readonly PlannedTask[],
    now: Date,
  ): Promise<void> {
    await db.scheduleTask.createMany({
      data: tasks.map(({ dueDate, dueUntil, ...task }) => ({
        ...task,
        id: uuid7(now.getTime()),
        tenantId,
        batchId,
        plannedDate: toColumn(dueDate),
        dueDate: toColumn(dueDate),
        dueUntil: dueUntil === null ? null : toColumn(dueUntil),
      })),
      skipDuplicates: true,
    });
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<TaskRow | null> {
    const t = await db.scheduleTask.findFirst({
      where: { tenantId, id, batch: { deletedAt: null } },
      include: WITH_BATCH,
    });
    return t && toRow(t);
  }

  async findByEvent(db: TxClient, tenantId: string, healthEventId: string): Promise<TaskRow | null> {
    const t = await db.scheduleTask.findFirst({ where: { tenantId, healthEventId }, include: WITH_BATCH });
    return t && toRow(t);
  }

  async ofBatch(db: TxClient, tenantId: string, batchId: string, status?: TaskStatus): Promise<TaskRow[]> {
    const rows = await db.scheduleTask.findMany({
      where: { tenantId, batchId, ...(status ? { status } : {}) },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      include: WITH_BATCH,
    });
    return rows.map(toRow);
  }

  /** Of running batches, soonest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly scope: BatchScope;
      readonly from: string | undefined;
      readonly to: string | undefined;
      readonly status: TaskStatus | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<TaskRow[]> {
    const { tenantId, scope, from, to, status } = filter;
    const rows = await db.scheduleTask.findMany({
      where: {
        AND: [
          {
            tenantId,
            batch: { status: 'ACTIVE', deletedAt: null, ...inBatchScope(scope) },
            dueDate: {
              ...(from === undefined ? {} : { gte: toColumn(from) }),
              ...(to === undefined ? {} : { lte: toColumn(to) }),
            },
            ...(status ? { status } : {}),
          },
          after ? laterThan(after) : {},
        ],
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      include: WITH_BATCH,
    });
    return rows.map(toRow);
  }

  async finish(
    db: TxClient,
    id: string,
    end: {
      readonly status: 'DONE' | 'SKIPPED';
      readonly doneAt: Date;
      readonly doneBy: string;
      readonly healthEventId?: string;
      readonly skipReason?: string;
    },
  ): Promise<TaskRow> {
    return toRow(await db.scheduleTask.update({ where: { id }, data: end, include: WITH_BATCH }));
  }

  async reopen(db: TxClient, id: string): Promise<void> {
    await db.scheduleTask.update({
      where: { id },
      data: { status: 'PENDING', doneAt: null, doneBy: null, healthEventId: null },
    });
  }

  async move(
    db: TxClient,
    moves: readonly TaskMove[],
    why: { readonly rescheduleReason: string; readonly rescheduledAt: Date; readonly rescheduledBy: string },
  ): Promise<void> {
    for (const { id, to, dueUntil } of moves) {
      await db.scheduleTask.update({
        where: { id },
        data: { ...why, dueDate: toColumn(to), dueUntil: dueUntil === null ? null : toColumn(dueUntil) },
      });
    }
  }

  /** The placement day changed: open tasks go along, except the date of one that was moved by hand. */
  async shiftOpen(db: TxClient, tenantId: string, batchId: string, days: number): Promise<void> {
    await db.$executeRaw`
      UPDATE schedule_task
         SET planned_date = planned_date + ${days}::int,
             due_date  = CASE WHEN rescheduled_at IS NULL THEN due_date + ${days}::int ELSE due_date END,
             due_until = CASE WHEN rescheduled_at IS NULL THEN due_until + ${days}::int ELSE due_until END
       WHERE tenant_id = ${tenantId}::uuid AND batch_id = ${batchId}::uuid AND status = 'PENDING'`;
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    batch: Prisma.BatchWhereInput,
  ): Promise<{ readonly seq: bigint; readonly task: TaskRow }[]> {
    const rows = await db.scheduleTask.findMany({
      where: { ...inFeedRange(range), batch },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_BATCH,
    });
    return rows.map((t) => ({ seq: t.syncSeq, task: toRow(t) }));
  }
}
