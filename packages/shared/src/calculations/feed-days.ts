import { type Decimal, type DecimalInput, safeDivide, sum, toDecimal } from '../money/decimal';

/** Number of most recent recorded days averaged for feed-days remaining (DomainModel §5.8). */
export const FEED_DAYS_WINDOW = 3;

/**
 * feedDaysRemaining = qtyOnHandKg / avg(daily feedKg over the last 3 recorded days).
 * `recentDailyFeedKg` is ordered oldest → newest; only the last 3 are used.
 * Null when there are no recorded days or the average is zero.
 */
export function feedDaysRemaining(
  qtyOnHandKg: DecimalInput,
  recentDailyFeedKg: readonly DecimalInput[],
): Decimal | null {
  const window = recentDailyFeedKg.slice(-FEED_DAYS_WINDOW);
  if (window.length === 0) return null;
  const avg = sum(window).dividedBy(window.length);
  return safeDivide(qtyOnHandKg, avg);
}

/** LOW_STOCK: fewer days remaining than the resolved threshold (alert rules, DomainModel §6). */
export function isLowStock(daysRemaining: DecimalInput | null, thresholdDays: DecimalInput): boolean {
  if (daysRemaining === null) return false;
  return toDecimal(daysRemaining).lessThan(toDecimal(thresholdDays));
}
