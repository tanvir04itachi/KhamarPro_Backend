import { type LocalDate } from '../../../shared/money';

/** Animals that died, were culled or were sold on a day. */
export interface Removal {
  readonly date: LocalDate;
  readonly count: number;
}

/** Animals sold on a day, with their settlement weight. */
export interface SoldAnimals extends Removal {
  readonly weightKg: string;
}

/** When a batch stood on its farm, and what left it day by day. */
export interface BatchPresence {
  readonly id: string;
  readonly unitId: string;
  readonly code: string;
  readonly name: string | null;
  readonly startDate: LocalDate;
  /** The closing day; null while the batch runs. */
  readonly closedOn: LocalDate | null;
  readonly initialQty: number;
  readonly removals: readonly Removal[];
}

/**
 * Living units at the start of each day from `from` to `to`, only for the days the batch was there. The
 * closing day counts: the birds stood there that morning. Closing losses and adjustments are dated on or
 * after the closing day, so the daily records and the sales are all that matters here.
 */
export function dailyPopulations(batch: BatchPresence, from: LocalDate, to: LocalDate): number[] {
  const first = batch.startDate.isAfter(from) ? batch.startDate : from;
  const last = batch.closedOn?.isBefore(to) ? batch.closedOn : to;
  const populations: number[] = [];
  for (let day = first; !day.isAfter(last); day = day.addDays(1)) {
    const gone = batch.removals.reduce((n, r) => (r.date.isBefore(day) ? n + r.count : n), 0);
    populations.push(batch.initialQty - gone);
  }
  return populations;
}

/** Living units at the end of a day, from the daily records and the sales. */
export const populationOn = (initialQty: number, removals: readonly Removal[], day: LocalDate): number =>
  removals.reduce((left, r) => (r.date.isAfter(day) ? left : left - r.count), initialQty);
