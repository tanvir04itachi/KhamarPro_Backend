import { type Decimal, type DecimalInput, sum, toDecimal } from '../money/decimal';

/** Mean of individual weights; null for an empty sample. */
export function meanWeight(weights: readonly DecimalInput[]): Decimal | null {
  if (weights.length === 0) return null;
  return sum(weights).dividedBy(weights.length);
}

/**
 * Coefficient of variation % = sample standard deviation / mean × 100 (DomainModel §5.4).
 * Needs at least 2 weights and a non-zero mean; otherwise null.
 */
export function cvPct(weights: readonly DecimalInput[]): Decimal | null {
  if (weights.length < 2) return null;
  const mean = meanWeight(weights);
  if (mean === null || mean.isZero()) return null;
  const values = weights.map(toDecimal);
  const squared = sum(values.map((w) => w.minus(mean).pow(2)));
  const stddev = squared.dividedBy(values.length - 1).sqrt();
  return stddev.dividedBy(mean).times(100);
}
