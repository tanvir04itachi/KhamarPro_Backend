import { type LocalDate } from '../dates/local-date';
import { type Decimal, type DecimalInput, toDecimal } from '../money/decimal';

/** Units a farmer gives feed in (FR-DLY-03). */
export type FeedUnit = 'KG' | 'G' | 'BAG' | 'SCOOP';

/** Feed in kg. A bag or scoop has no fixed weight, so its `kgPerUnit` must be given. */
export function feedLineKg(line: {
  readonly qty: DecimalInput;
  readonly qtyUnit: FeedUnit;
  readonly kgPerUnit?: DecimalInput | null;
}): Decimal {
  const qty = toDecimal(line.qty);
  if (line.qtyUnit === 'KG') return qty;
  if (line.qtyUnit === 'G') return qty.dividedBy(1000);
  if (line.kgPerUnit === undefined || line.kgPerUnit === null) {
    throw new RangeError(`kgPerUnit is required for ${line.qtyUnit}`);
  }
  return qty.times(toDecimal(line.kgPerUnit));
}

/** Days back an entry may be written without approval, unless the tenant sets another number (BR-05). */
export const DEFAULT_BACKDATE_WINDOW_DAYS = 3;

/** Late: written after its day (FR-DLY-07). Older than the window: a manager must approve it (BR-05). */
export function lateEntry(
  recordDate: LocalDate,
  writtenOn: LocalDate,
  windowDays: number = DEFAULT_BACKDATE_WINDOW_DAYS,
): { readonly isLate: boolean; readonly needsApproval: boolean } {
  const daysBack = recordDate.daysUntil(writtenOn);
  return { isLate: daysBack > 0, needsApproval: daysBack > windowDays };
}
