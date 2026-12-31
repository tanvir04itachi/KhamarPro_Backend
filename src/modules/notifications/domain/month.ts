import { dhakaDate, dhakaStartOfDayUtc, LocalDate } from '../../../shared/money';

/** YYYY-MM in Dhaka. */
export const monthOf = (at: Date): string => dhakaDate(at).toString().slice(0, 7);

/** From the first moment of the month to that of the next one. */
export function monthRange(month: string): { readonly from: Date; readonly to: Date } {
  const first = LocalDate.parse(`${month}-01`);
  const next = LocalDate.parse(`${first.addDays(31).toString().slice(0, 7)}-01`);
  return { from: dhakaStartOfDayUtc(first), to: dhakaStartOfDayUtc(next) };
}
