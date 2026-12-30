import { type ScheduleItemType } from '@prisma/client';

import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';

/** An item of the schedule in the template (FR-HLT-01). */
export interface ScheduleItem {
  readonly code: string;
  readonly type: ScheduleItemType;
  readonly fromDay: number;
  readonly toDay: number | null;
  readonly repeatEveryDays: number | null;
  readonly nameBn: string;
  readonly nameEn: string;
  readonly note: string | null;
}

export interface PlannedTask {
  readonly itemKey: string;
  readonly day: number;
  readonly kind: ScheduleItemType;
  readonly nameBn: string;
  readonly nameEn: string;
  readonly note: string | null;
  readonly dueDate: string;
  readonly dueUntil: string | null;
}

/** How far ahead the tasks of an item without a last day are made; whoever finishes a task adds more. */
export const TASKS_AHEAD_DAYS = 28;

/**
 * The tasks of a batch (FR-HLT-02). Day 0 is the placement. An item that repeats gives one task per
 * repeat, up to its last day or four weeks ahead; repeats from before the batch was written down are left
 * out, because nobody can weigh in the past. A single task is always there: the farmer says whether it was
 * done.
 */
export function planTasks(input: {
  readonly schedule: readonly ScheduleItem[];
  readonly startDate: LocalDate;
  readonly recordedOn: LocalDate;
  readonly today: LocalDate;
}): PlannedTask[] {
  const { startDate, recordedOn } = input;
  const lastDay = startDate.daysUntil(input.today) + TASKS_AHEAD_DAYS;
  return input.schedule.flatMap((item) => {
    const { code: itemKey, type: kind, nameBn, nameEn, note, fromDay, toDay } = item;
    const task = (day: number, until: number | null): PlannedTask => ({
      itemKey,
      day,
      kind,
      nameBn,
      nameEn,
      note,
      dueDate: startDate.addDays(day).toString(),
      dueUntil: until === null ? null : startDate.addDays(until).toString(),
    });
    const step = item.repeatEveryDays;
    if (step === null || step < 1) return [task(fromDay, toDay)];
    const tasks: PlannedTask[] = [];
    for (let day = fromDay; day <= (toDay ?? lastDay); day += step) {
      if (!startDate.addDays(day).isBefore(recordedOn)) tasks.push(task(day, null));
    }
    return tasks;
  });
}

export interface OpenTask {
  readonly id: string;
  readonly kind: ScheduleItemType;
  readonly dueDate: string;
  readonly dueUntil: string | null;
}

export interface TaskMove {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly dueUntil: string | null;
}

/** The distance between two vaccinations matters; a weighing or a check has its own rhythm. */
const FOLLOWS: ReadonlySet<ScheduleItemType> = new Set(['VACCINATION', 'TREATMENT']);

/**
 * What moving a task does to the schedule (FR-HLT-05, M-57), the task itself first. When a vaccination or
 * treatment is put off, the later open ones of the same kind go back by as many days, so that they keep
 * their distance. Bringing one forward moves nothing else.
 */
export function movesOf(task: OpenTask, open: readonly OpenTask[], to: LocalDate): TaskMove[] {
  const days = LocalDate.parse(task.dueDate).daysUntil(to);
  if (days === 0) return [];
  const until = task.dueUntil !== null && LocalDate.parse(task.dueUntil).isBefore(to) ? null : task.dueUntil;
  const own = { id: task.id, from: task.dueDate, to: to.toString(), dueUntil: until };
  if (days < 0 || !FOLLOWS.has(task.kind)) return [own];
  const later = open.filter((t) => t.id !== task.id && t.kind === task.kind && t.dueDate > task.dueDate);
  const shifted = (date: string): string => LocalDate.parse(date).addDays(days).toString();
  return [
    own,
    ...later.map((t) => ({
      id: t.id,
      from: t.dueDate,
      to: shifted(t.dueDate),
      dueUntil: t.dueUntil && shifted(t.dueUntil),
    })),
  ];
}

const MAX_AHEAD_DAYS = 365;

/** `today` is the day the user chose the date: a phone may send it later. */
export function assertNewDueDate(to: LocalDate, today: LocalDate): void {
  if (to.isBefore(today)) {
    throw new DomainError('VALIDATION_FAILED', [
      { field: 'newDueDate', issue: 'inPast', first: today.toString() },
    ]);
  }
  const last = today.addDays(MAX_AHEAD_DAYS);
  if (to.isAfter(last)) {
    throw new DomainError('VALIDATION_FAILED', [
      { field: 'newDueDate', issue: 'tooLate', last: last.toString() },
    ]);
  }
}
