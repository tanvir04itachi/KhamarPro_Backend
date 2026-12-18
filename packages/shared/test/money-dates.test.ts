import { describe, expect, it } from 'vitest';

import {
  daysBetween,
  dhakaDate,
  dhakaStartOfDayUtc,
  dhakaToday,
  Kg,
  LocalDate,
  Money,
  Percent,
  roundHalfUp,
  safeDivide,
  sum,
  sumMoney,
  toDecimal,
  toFixedString,
} from '../src';

describe('Decimal inputs', () => {
  it('accepts decimal strings and integers but refuses fractional numbers and junk', () => {
    expect(toDecimal('223400.00').toFixed(2)).toBe('223400.00');
    expect(toDecimal(' 12 ').toFixed(0)).toBe('12');
    expect(toDecimal(960).toFixed(0)).toBe('960');
    expect(() => toDecimal(0.1)).toThrow(TypeError);
    expect(() => toDecimal('1e5')).toThrow(TypeError);
    expect(() => toDecimal('12,000')).toThrow(TypeError);
  });

  it('rounds half-up, including negatives, only when asked', () => {
    expect(roundHalfUp('2.345', 2).toFixed(2)).toBe('2.35');
    expect(roundHalfUp('-2.345', 2).toFixed(2)).toBe('-2.35');
    expect(toFixedString('1.005', 2)).toBe('1.01');
    expect(toFixedString('0.5', 0)).toBe('1');
    expect(sum([]).toFixed(0)).toBe('0');
    expect(safeDivide('1', '0')).toBeNull();
    // 0.1 + 0.2 is exact with decimals
    expect(toDecimal('0.1').plus('0.2').toFixed()).toBe('0.3');
  });
});

describe('Money, Kg, Percent', () => {
  it('keeps full precision and rounds to scale in JSON', () => {
    const m = Money.of('100.005').plus('0.001').times(2);
    expect(m.toString()).toBe('200.01');
    expect(JSON.stringify({ m })).toBe('{"m":"200.01"}');
    expect(m.round().toDecimal().toFixed()).toBe('200.01');
    expect(Money.of('10').minus(Money.of('2.5')).dividedBy(3).toString()).toBe('2.50');
    expect(() => Money.of('1').dividedBy(0)).toThrow(RangeError);
    expect(Money.zero().isZero()).toBe(true);
    expect(Money.of('-1').isNegative()).toBe(true);
    expect(Money.of('0').isNegative()).toBe(false);
    expect(Money.of('5').equals('5.00')).toBe(true);
    expect(Money.of('5').compare(Money.of('6'))).toBe(-1);
    expect(sumMoney([Money.of('1.10'), Money.of('2.20')]).toString()).toBe('3.30');
  });

  it('formats weight with 3 dp and percent with 2 dp', () => {
    expect(Kg.of('1920').toString()).toBe('1920.000');
    expect(Kg.zero().plus('0.0005').toString()).toBe('0.001');
    expect(Percent.of('96').toString()).toBe('96.00');
    expect(Percent.ratio(40, 1000)?.toString()).toBe('4.00');
    expect(Percent.ratio(1, 0)).toBeNull();
  });
});

describe('LocalDate and Dhaka business dates', () => {
  it('parses, validates and prints YYYY-MM-DD', () => {
    const d = LocalDate.parse('2026-12-10');
    expect([d.year, d.month, d.day]).toEqual([2026, 12, 10]);
    expect(String(d)).toBe('2026-12-10');
    expect(JSON.stringify({ d })).toBe('{"d":"2026-12-10"}');
    expect(LocalDate.of(2024, 2, 29).toString()).toBe('2024-02-29');
    expect(() => LocalDate.parse('2026-02-30')).toThrow(RangeError);
    expect(() => LocalDate.parse('10/12/2026')).toThrow(RangeError);
    expect(LocalDate.tryParse('nope')).toBeNull();
    expect(() => LocalDate.fromEpochDay(1.5)).toThrow(RangeError);
  });

  it('does date arithmetic across month and year ends', () => {
    const d = LocalDate.parse('2026-12-30');
    expect(d.addDays(3).toString()).toBe('2027-01-02');
    expect(d.addDays(-30).toString()).toBe('2026-11-30');
    expect(() => d.addDays(0.5)).toThrow(RangeError);
    expect(daysBetween(LocalDate.parse('2026-12-10'), LocalDate.parse('2026-12-17'))).toBe(7);
    expect(d.isAfter(d.addDays(-1))).toBe(true);
    expect(d.isBefore(d.addDays(1))).toBe(true);
    expect(d.equals(LocalDate.fromEpochDay(d.toEpochDay()))).toBe(true);
    expect(d.compare(d)).toBe(0);
    expect(d.compare(d.addDays(1))).toBe(-1);
    expect(d.compare(d.addDays(-1))).toBe(1);
  });

  it('uses the Asia/Dhaka date, not the UTC date (CodingStandards §2)', () => {
    // 18:30 UTC on 9 Dec = 00:30 on 10 Dec in Dhaka
    expect(dhakaDate(new Date('2026-12-09T18:30:00Z')).toString()).toBe('2026-12-10');
    // 17:59 UTC is still 23:59 on 9 Dec in Dhaka
    expect(dhakaToday(new Date('2026-12-09T17:59:00Z')).toString()).toBe('2026-12-09');
    expect(dhakaStartOfDayUtc(LocalDate.parse('2026-12-10')).toISOString()).toBe('2026-12-09T18:00:00.000Z');
    expect(() => dhakaDate(new Date('invalid'))).toThrow(RangeError);
  });
});
