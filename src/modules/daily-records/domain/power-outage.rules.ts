import { allocateProportional, popDays } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, type LocalDate, toFixedString } from '../../../shared/money';
import { type BatchPresence, dailyPopulations } from '../../batches';

/** What a member enters, decimals as fixed-scale strings. */
export interface OutageData {
  readonly startAt: Date;
  /** Null while the power is still out. */
  readonly endAt: Date | null;
  readonly generatorMinutes: number;
  readonly fuelLitres: string | null;
  readonly fuelCost: string | null;
}

/** A phone clock may run a little ahead of the server. */
const CLOCK_SKEW_MS = 5 * 60_000;

export function assertTimes(data: Pick<OutageData, 'startAt' | 'endAt'>, now: Date): void {
  const latest = now.getTime() + CLOCK_SKEW_MS;
  for (const field of ['startAt', 'endAt'] as const) {
    if ((data[field]?.getTime() ?? 0) > latest) {
      throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'inFuture' }]);
    }
  }
  if (data.endAt && data.endAt <= data.startAt) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'endAt', issue: 'notAfterStart' }]);
  }
}

/** Whole minutes without power, up to now while it is still out. */
export function outageMinutes(data: Pick<OutageData, 'startAt' | 'endAt'>, now: Date): number {
  return Math.max(0, Math.floor(((data.endAt ?? now).getTime() - data.startAt.getTime()) / 60_000));
}

/**
 * Whoever works on the farm may end an outage that is still going on: the evening worker notes the start,
 * the morning worker the end. Afterwards a worker corrects only their own record, on the day it was
 * written or ended, as with daily entries (DomainModel §8.1); owners and managers any. `editedOn` is the
 * day of the correction itself, which may arrive later (writtenOn).
 */
export function assertMayEdit(
  outage: { readonly createdBy: string; readonly createdAt: Date; readonly endAt: Date | null },
  editor: { readonly userId: string; readonly mayEditPast: boolean },
  editedOn: LocalDate,
): void {
  if (editor.mayEditPast || outage.endAt === null) return;
  if (outage.createdBy !== editor.userId) {
    throw new DomainError('FORBIDDEN_ROLE', [{ field: 'id', issue: 'notOwnEntry' }]);
  }
  const today = editedOn.toString();
  if (![outage.createdAt, outage.endAt].some((at) => dhakaDate(at).toString() === today)) {
    throw new DomainError('FORBIDDEN_ROLE', [{ field: 'id', issue: 'pastDay' }]);
  }
}

/** The Dhaka days an outage touches. One that ends at midnight does not touch the new day. */
export function outageDays(
  data: Pick<OutageData, 'startAt' | 'endAt'>,
  now: Date,
): { readonly from: LocalDate; readonly to: LocalDate } {
  const from = dhakaDate(data.startAt);
  const to = dhakaDate(new Date((data.endAt ?? now).getTime() - 1));
  return { from, to: to.isBefore(from) ? from : to };
}

export interface FuelShare {
  readonly batch: BatchPresence;
  /** Null when no fuel cost was entered. */
  readonly amount: string | null;
  /** Population-days. */
  readonly weight: number;
}

/**
 * The fuel cost is carried by the batches on the farm on the days of the outage, by population-days
 * (SRS §8.6, DomainModel §5.9). The shares add up to the cost; without a batch nobody carries it.
 */
export function fuelShares(data: OutageData, batches: readonly BatchPresence[], now: Date): FuelShare[] {
  const { from, to } = outageDays(data, now);
  const present = batches
    .map((batch) => ({ batch, weight: popDays(dailyPopulations(batch, from, to)) }))
    .filter((b) => b.weight > 0);
  const shares = allocateProportional(
    data.fuelCost ?? 0,
    present.map((b) => ({ key: b.batch.id, weight: b.weight })),
  );
  return present.map(({ batch, weight }, i) => {
    const share = shares[i];
    return { batch, amount: data.fuelCost !== null && share ? toFixedString(share.amount, 2) : null, weight };
  });
}
