import { DomainError } from '../../../shared/errors/domain-error';
import { type LocalDate } from '../../../shared/money';

/** Sales that were not cancelled. */
export interface BatchSales {
  /** Settlement weight of the animals. */
  readonly weightKg: string;
  /** After deductions, with litter and other by-products. */
  readonly revenue: string;
  readonly due: string;
}

/** Counts and feed that change a batch, summed over its records. */
export interface BatchTotals {
  readonly mortality: number;
  readonly culls: number;
  readonly lost: number;
  readonly sold: number;
  /** Fixed to 3 decimals. */
  readonly feedKg: string;
  /** Of the feed that came out of the stock (B21). */
  readonly feedCost: string;
  /** Of vaccines, medicines and the like that came out of the stock (B23). */
  readonly healthCost: string;
  /** Written down for this batch only (B29). */
  readonly expenseCost: string;
  /** Its share of the common costs of the farm, generator fuel included (B29). */
  readonly overheadCost: string;
  /** Left out before the first sale (B28). */
  readonly sales?: BatchSales;
  /** The last day blocked by approved withdrawal data (B24). */
  readonly withdrawalBlockedUntil?: string;
  /** The latest weighing (B19). */
  readonly latestSample?: { readonly sampleDate: string; readonly avgWeightKg: string };
}

/**
 * Days a closed batch still takes late entries (FR-BAT-07), from the tenant setting `closeGraceDays`.
 * Without a setting it locks at once.
 */
const DEFAULT_CLOSE_GRACE_DAYS = 0;
const MAX_CLOSE_GRACE_DAYS = 30;
export function closeGraceDays(settings: unknown): number {
  const value: unknown = (settings as { closeGraceDays?: unknown } | null | undefined)?.closeGraceDays;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_CLOSE_GRACE_DAYS
    ? value
    : DEFAULT_CLOSE_GRACE_DAYS;
}

/** A closed batch is read-only (INV-09); its corrections go through adjustments (AC-13). */
export function assertOpen(batch: { readonly status: string }): void {
  if (batch.status !== 'ACTIVE') throw new DomainError('BATCH_CLOSED');
}

/** Records may still be written while the batch runs, and in its grace period after closing (FR-BAT-07). */
export function assertRecordable(
  batch: { readonly status: string; readonly closeGraceUntil: Date | null },
  now: Date,
): void {
  const inGrace = batch.status === 'CLOSED' && batch.closeGraceUntil !== null && now < batch.closeGraceUntil;
  if (batch.status !== 'ACTIVE' && !inGrace) throw new DomainError('BATCH_CLOSED');
}

export function assertPlacedBy(startDate: LocalDate, today: LocalDate): void {
  if (startDate.isAfter(today)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'startDate', issue: 'inFuture' }]);
  }
}

/** The birds or fish left at closing must all be accounted for (BR-02). */
export function assertAllAccountedFor(population: number, removed: number): void {
  if (removed > population)
    throw new DomainError('POPULATION_EXCEEDED', [
      { field: 'population', issue: 'moreThanLeft', population },
    ]);
  if (removed < population) {
    throw new DomainError('BATCH_HAS_POPULATION', [
      { field: 'population', issue: 'notAccountedFor', remaining: population - removed },
    ]);
  }
}

/** Living units: placed, minus everything that left. Negative when the records are wrong. */
export const unitsLeft = (initialQty: number, t: BatchTotals): number =>
  initialQty - t.mortality - t.culls - t.lost - t.sold;

/** Corrections may move birds between causes, but no total may fall below zero (AC-13, INV-01). */
export function assertTotals(totals: BatchTotals, population: number): void {
  const negative = (['mortality', 'culls', 'lost'] as const).filter((k) => totals[k] < 0);
  if (totals.feedKg.startsWith('-')) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'feedKg', issue: 'totalBelowZero' }]);
  }
  if (negative.length > 0) {
    throw new DomainError(
      'VALIDATION_FAILED',
      negative.map((field) => ({ field, issue: 'totalBelowZero' })),
    );
  }
  if (population < 0) {
    throw new DomainError('POPULATION_EXCEEDED', [
      { field: 'population', issue: 'belowZero', exceededBy: -population },
    ]);
  }
}
