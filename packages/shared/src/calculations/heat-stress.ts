import { type HeatBand } from '../enums/domain';
import { Decimal, type DecimalInput, toDecimal } from '../money/decimal';

/**
 * Temperature-humidity index. The formula is expert-owned configuration (SA-17), so it is a strategy
 * selected by `formulaId` (DomainModel §5.7). Placeholder until the expert approves the final one.
 */
export type ThiFormula = (tempC: Decimal, rhPct: Decimal) => Decimal;

export const THI_FORMULAS: Readonly<Record<string, ThiFormula>> = Object.freeze({
  /** THI = 0.8 × T + (RH / 100) × (T − 14.4) + 46.4 */
  THI_POULTRY_V1: (t: Decimal, rh: Decimal): Decimal =>
    new Decimal('0.8')
      .times(t)
      .plus(rh.dividedBy(100).times(t.minus('14.4')))
      .plus('46.4'),
});

export const DEFAULT_THI_FORMULA_ID = 'THI_POULTRY_V1';

export function thi(
  tempC: DecimalInput,
  rhPct: DecimalInput,
  formulaId: string = DEFAULT_THI_FORMULA_ID,
): Decimal {
  const formula = THI_FORMULAS[formulaId];
  if (!formula) throw new RangeError(`Unknown THI formula "${formulaId}"`);
  return formula(toDecimal(tempC), toDecimal(rhPct));
}

export interface HeatBandThreshold {
  readonly band: HeatBand;
  readonly min: DecimalInput;
}

/**
 * The band whose `min` is the highest one not above `thiValue`; NORMAL when none applies.
 * Thresholds come from config[species][ageBand] (catalog data), never from code.
 */
export function heatBand(thiValue: DecimalInput, thresholds: readonly HeatBandThreshold[]): HeatBand {
  const value = toDecimal(thiValue);
  const sorted = [...thresholds].sort((a, b) => toDecimal(b.min).comparedTo(toDecimal(a.min)));
  for (const t of sorted) {
    if (value.greaterThanOrEqualTo(toDecimal(t.min))) return t.band;
  }
  return 'NORMAL';
}

/** Forecast risk uses the maximum THI over the next 24–72 h; null for an empty forecast. */
export function maxThi(values: readonly DecimalInput[]): Decimal | null {
  if (values.length === 0) return null;
  return Decimal.max(...values.map(toDecimal));
}
