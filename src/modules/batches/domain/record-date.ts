import { DEFAULT_BACKDATE_WINDOW_DAYS } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, type LocalDate } from '../../../shared/money';

const MAX_BACKDATE_WINDOW_DAYS = 365;

/** Days back an entry needs no approval: tenant setting `backdateWindowDays`, default 3 (BR-05). */
export function backdateWindowDays(settings: unknown): number {
  const value: unknown = (settings as { backdateWindowDays?: unknown } | null | undefined)
    ?.backdateWindowDays;
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_BACKDATE_WINDOW_DAYS
    ? value
    : DEFAULT_BACKDATE_WINDOW_DAYS;
}

/** Longest time a phone may stay offline (SyncProtocol §1); an older claim is not believed. */
const OFFLINE_DAYS = 14;

/**
 * When an entry or a correction was written. A phone without a connection sends it days later, so its own
 * time counts, but only inside the offline period and never in the future.
 */
export function writtenAt(onDevice: Date | null, now: Date): Date {
  const age = onDevice ? now.getTime() - onDevice.getTime() : -1;
  const believable = age >= 0 && age <= OFFLINE_DAYS * 86_400_000;
  return believable && onDevice ? onDevice : now;
}

/** The Dhaka day of `writtenAt`. */
export const writtenOn = (onDevice: Date | null, now: Date): LocalDate => dhakaDate(writtenAt(onDevice, now));

/** A day of the batch: from placement to today, or to the closing day. */
export function assertRecordDate(
  date: LocalDate,
  first: LocalDate,
  last: LocalDate,
  field = 'recordDate',
): void {
  if (date.isBefore(first)) {
    throw new DomainError('VALIDATION_FAILED', [
      { field, issue: 'beforePlacement', startDate: first.toString() },
    ]);
  }
  if (date.isAfter(last)) {
    throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'tooLate', last: last.toString() }]);
  }
}
