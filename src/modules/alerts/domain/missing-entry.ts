import { dhakaDate, dhakaStartOfDayUtc, type LocalDate } from '../../../shared/money';

/** A check that comes later than this after the cutoff says nothing: nobody writes the day at night. */
const WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * The day whose cutoff ("20:00", Dhaka) passed at or shortly before the time of the check; null when none
 * did. A cutoff late in the evening may belong to the day before.
 */
export function dayToCheck(cutoff: string, slot: Date): LocalDate | null {
  const [hours = 0, minutes = 0] = cutoff.split(':').map(Number);
  const today = dhakaDate(slot);
  for (const day of [today, today.addDays(-1)]) {
    const since = slot.getTime() - dhakaStartOfDayUtc(day).getTime() - (hours * 60 + minutes) * 60_000;
    if (since >= 0 && since < WINDOW_MS) return day;
  }
  return null;
}
