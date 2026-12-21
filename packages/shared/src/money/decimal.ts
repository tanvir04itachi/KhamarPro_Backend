import DecimalJs from 'decimal.js';

/**
 * The one Decimal constructor used everywhere (backend, web, Android).
 * Precision is high enough that intermediate values never lose digits; rounding is half-up
 * and happens only at the boundary (persist / display), DomainModel §5.
 */
export const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });
export type Decimal = InstanceType<typeof Decimal>;

/** Accepted inputs: Decimal, a decimal string, or an integer number (counts). Never a fractional number. */
export type DecimalInput = Decimal | string | number;

const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

/** Converts an input to Decimal. Fractional JS numbers are refused: money and weight travel as strings. */
export function toDecimal(value: DecimalInput): Decimal {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(`Fractional or unsafe number ${value}: pass money and weight as decimal strings`);
    }
    return new Decimal(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!DECIMAL_STRING.test(trimmed)) {
      throw new TypeError(`Not a decimal string: "${value}"`);
    }
    return new Decimal(trimmed);
  }
  return new Decimal(value);
}

/** Rounds half-up (0.5 → 1, −0.5 → −1) to `dp` decimal places. */
export function roundHalfUp(value: DecimalInput, dp: number): Decimal {
  return toDecimal(value).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
}

/** Fixed-point string, rounded half-up, e.g. toFixedString("1.005", 2) === "1.01". */
export function toFixedString(value: DecimalInput, dp: number): string {
  return roundHalfUp(value, dp).toFixed(dp);
}

/** Sum of any number of decimal inputs (0 for an empty list). */
export function sum(values: readonly DecimalInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0));
}

/** Divides, returning null when the divisor is zero (a formula is "unavailable", never a fabricated zero). */
export function safeDivide(numerator: DecimalInput, divisor: DecimalInput): Decimal | null {
  const d = toDecimal(divisor);
  if (d.isZero()) return null;
  return toDecimal(numerator).dividedBy(d);
}
