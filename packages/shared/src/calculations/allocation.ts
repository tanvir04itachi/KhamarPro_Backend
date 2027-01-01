import { type AllocationRule, type ExpenseCategory } from '../enums/domain';
import { Decimal, type DecimalInput, sum, toDecimal } from '../money/decimal';

export interface AllocationShare {
  readonly key: string;
  /** Weight of this share: pop-days, area, biomass share … (DomainModel §5.9). Must be ≥ 0. */
  readonly weight: DecimalInput;
}

export interface Allocation {
  readonly key: string;
  readonly amount: Decimal;
}

const CENT = new Decimal('0.01');

/**
 * Splits `total` across shares in proportion to their weights, rounded to 2 dp so that the parts
 * add up to the (2 dp) total exactly. Rounding residue goes one paisa at a time to the largest
 * fractional remainders, ties broken by input order, so the result is deterministic (TV-18).
 * Used for POP_DAYS, AREA and polyculture biomass shares. All weights zero → nothing is allocated.
 */
export function allocateProportional(total: DecimalInput, shares: readonly AllocationShare[]): Allocation[] {
  const weights = shares.map((s) => {
    const w = toDecimal(s.weight);
    if (w.isNegative() && !w.isZero()) throw new RangeError(`Negative weight for "${s.key}"`);
    return w;
  });
  const weightSum = sum(weights);
  if (shares.length === 0 || weightSum.isZero())
    return shares.map((s) => ({ key: s.key, amount: new Decimal(0) }));

  const totalRounded = toDecimal(total).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const sign = totalRounded.isNegative() ? -1 : 1;
  const absTotal = totalRounded.abs();

  const exact = weights.map((w) => absTotal.times(w).dividedBy(weightSum));
  const floored = exact.map((e) => e.toDecimalPlaces(2, Decimal.ROUND_DOWN));
  let residueCents = absTotal.minus(sum(floored)).dividedBy(CENT).round().toNumber();

  const order = exact
    .map((e, i) => ({ i, remainder: e.minus(floored[i] as Decimal) }))
    .sort((a, b) => b.remainder.comparedTo(a.remainder) || a.i - b.i);

  const amounts = [...floored];
  for (let k = 0; residueCents > 0; k = (k + 1) % order.length, residueCents--) {
    const idx = (order[k] as { i: number }).i;
    amounts[idx] = (amounts[idx] as Decimal).plus(CENT);
  }
  return shares.map((s, i) => ({ key: s.key, amount: (amounts[i] as Decimal).times(sign) }));
}

/** popDays_b = Σ over days of population_b(day). */
export function popDays(dailyPopulations: readonly number[]): number {
  return dailyPopulations.reduce((acc, p) => {
    if (!Number.isSafeInteger(p) || p < 0) throw new RangeError('Population must be a whole number ≥ 0');
    return acc + p;
  }, 0);
}

/**
 * DAYS rule for a lease: batch b gets cost × activeDays_b / leaseDays (2 dp, half-up); whatever is
 * left is idle cost for the days the unit stood empty (DomainModel §5.9).
 */
export function allocateByDays(
  cost: DecimalInput,
  leaseDays: number,
  batches: readonly { readonly key: string; readonly activeDays: number }[],
): { allocations: Allocation[]; idle: Decimal } {
  if (!Number.isSafeInteger(leaseDays) || leaseDays <= 0) throw new RangeError('leaseDays must be > 0');
  const total = toDecimal(cost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const usedDays = batches.reduce((acc, b) => acc + b.activeDays, 0);
  if (usedDays > leaseDays) throw new RangeError('Active days exceed lease days');
  const allocations = batches.map((b) => ({
    key: b.key,
    amount: total.times(b.activeDays).dividedBy(leaseDays).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
  }));
  return { allocations, idle: total.minus(sum(allocations.map((a) => a.amount))) };
}

/** How a shared cost is split between batches; DIRECT costs are not split. */
export type SharedRule = Exclude<AllocationRule, 'DIRECT'>;

/**
 * The rule of a shared cost until the owner chooses another (DomainModel §5.9): a lease by days, everything
 * else by population-days, as electricity, salaries and generator fuel.
 */
export const defaultAllocationRule = (category: ExpenseCategory): SharedRule =>
  category === 'LEASE' ? 'DAYS' : 'POP_DAYS';
