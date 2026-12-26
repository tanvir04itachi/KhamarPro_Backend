import { expect } from 'vitest';

import { Decimal, type DecimalInput, toDecimal } from '../src/money/decimal';

/** Decimal places written in an expected value: "365.7" → 1, "4.00" → 2, "960" → 0. */
export function dpOf(expected: string): number {
  const dot = expected.indexOf('.');
  return dot === -1 ? 0 : expected.length - dot - 1;
}

/**
 * Asserts that `actual`, rounded half-up to the precision written in `expected`, equals it.
 * Vectors in DomainModel §7 give display values; the code keeps full precision.
 */
export function expectRounded(actual: DecimalInput | null | undefined, expected: string): void {
  expect(actual, `expected ${expected}, got null`).not.toBeNull();
  expect(actual).not.toBeUndefined();
  const value = toDecimal(actual as DecimalInput);
  expect(value.toDecimalPlaces(dpOf(expected), Decimal.ROUND_HALF_UP).toFixed(dpOf(expected))).toBe(expected);
}
