import { type Decimal, type DecimalInput, safeDivide, toDecimal } from '../money/decimal';

export interface MortalitySpikeRule {
  /** % of the animals alive that morning. */
  readonly dailyPctAbove: DecimalInput;
  /** Times the average of the days before; left out: only the percentage counts. */
  readonly averageMultiplier?: DecimalInput;
}

export interface MortalitySpike {
  readonly pct: Decimal;
  /** Deaths per day over the days before; null when they are not all recorded. */
  readonly average: Decimal | null;
  readonly above: readonly ('PCT' | 'AVERAGE')[];
}

/**
 * Whether more animals died on a day than the rule allows (DomainModel §6). The average counts only from
 * one death per day: with fewer, a single death would already be a multiple of it.
 */
export function mortalitySpike(
  day: {
    readonly deaths: number;
    readonly aliveAtStart: number;
    /** Deaths of the days before that the average is made of; null when one of them has no record. */
    readonly daysBefore: readonly number[] | null;
  },
  rule: MortalitySpikeRule,
): MortalitySpike | null {
  const share = safeDivide(day.deaths, day.aliveAtStart);
  if (day.deaths <= 0 || share === null) return null;
  const pct = share.times(100);
  const before = day.daysBefore ?? [];
  const average = safeDivide(
    before.reduce((n, d) => n + d, 0),
    before.length,
  );
  const above: ('PCT' | 'AVERAGE')[] = [];
  if (pct.greaterThan(toDecimal(rule.dailyPctAbove))) above.push('PCT');
  if (
    rule.averageMultiplier !== undefined &&
    average?.greaterThanOrEqualTo(1) &&
    average.times(toDecimal(rule.averageMultiplier)).lessThan(day.deaths)
  ) {
    above.push('AVERAGE');
  }
  return above.length > 0 ? { pct, average, above } : null;
}
