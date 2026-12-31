import { type ScheduleItemType, type SpeciesGroup } from '@prisma/client';

import { type LocalDate } from '../../../shared/money';
import { type SoldAnimals } from '../../batches';
import { type TemplateSnapshot } from '../../catalog';

export interface DayFact {
  readonly date: LocalDate;
  readonly mortality: number;
  readonly culls: number;
  readonly feedKg: string;
}

export interface TaskFact {
  readonly id: string;
  readonly itemKey: string;
  readonly kind: ScheduleItemType;
  readonly nameBn: string;
  readonly nameEn: string;
  readonly dueDate: LocalDate;
}

/** Everything the evaluators know about a running batch. */
export interface BatchFacts {
  readonly today: LocalDate;
  readonly startDate: LocalDate;
  readonly initialQty: number;
  readonly initialAvgWeightKg: string | null;
  readonly group: SpeciesGroup;
  readonly curves: TemplateSnapshot['curves'];
  /** Recorded days, oldest first. */
  readonly days: readonly DayFact[];
  /** Animals sold, sale by sale. */
  readonly sold: readonly SoldAnimals[];
  /** The latest weighing. */
  readonly sample: { readonly id: string; readonly date: LocalDate; readonly avgWeightKg: string } | null;
  /** Open tasks up to a month ahead, soonest first. */
  readonly tasks: readonly TaskFact[];
  /** The latest suspicion of a notifiable disease that was not cancelled. */
  readonly suspicion: { readonly eventId: string; readonly date: LocalDate } | null;
  /** The last day blocked by approved withdrawal data; may be past. */
  readonly withdrawalBlockedUntil: LocalDate | null;
}
