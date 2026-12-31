import { describe, expect, it } from 'vitest';

import {
  BatchStatus,
  decodeEnum,
  ERROR_CATALOGUE,
  ErrorCode,
  errorMessage,
  formatKg,
  formatMoney,
  formatMoneyShort,
  formatNumber,
  httpStatusFor,
  isEnumValue,
  isErrorCode,
  parseLocalizedDecimal,
  Role,
  SpeciesCategory,
  speciesGroupOf,
  toBnDigits,
  toLatnDigits,
  WARNING_CATALOGUE,
  warningMessage,
} from '../src';

describe('enums (DomainModel §2)', () => {
  it('exposes UPPER_SNAKE_CASE string values and tolerates unknown values', () => {
    expect(BatchStatus.ACTIVE).toBe('ACTIVE');
    expect(Object.isFrozen(Role)).toBe(true);
    expect(isEnumValue(BatchStatus, 'CLOSED')).toBe(true);
    expect(isEnumValue(BatchStatus, 'toString')).toBe(false);
    expect(isEnumValue(BatchStatus, 1)).toBe(false);
    expect(decodeEnum(BatchStatus, 'ARCHIVED', 'OTHER')).toBe('OTHER');
    expect(decodeEnum(BatchStatus, 'ACTIVE', 'OTHER')).toBe('ACTIVE');
  });

  it('puts every species category in one group, shrimp with fish', () => {
    const fish = Object.values(SpeciesCategory).filter((c) => speciesGroupOf(c) === 'FISH');
    expect(fish).toEqual(['FISH', 'SHRIMP']);
    expect(speciesGroupOf('BROILER')).toBe('POULTRY');
  });
});

describe('error catalogue (APIEndpoint §2)', () => {
  it('has a status, Bangla and English message for every code', () => {
    for (const [code, def] of Object.entries(ERROR_CATALOGUE)) {
      expect(ErrorCode[code as keyof typeof ErrorCode]).toBe(code);
      expect(def.httpStatus).toBeGreaterThanOrEqual(200);
      expect(def.bn).toMatch(/[\u0980-\u09FF]/);
      expect(def.en).toMatch(/^[\x20-\x7E]+$/);
    }
    for (const w of Object.values(WARNING_CATALOGUE)) {
      expect(w.bn).toMatch(/[\u0980-\u09FF]/);
      expect(w.en.length).toBeGreaterThan(0);
    }
  });

  it('maps codes to statuses and messages', () => {
    expect(httpStatusFor('POPULATION_EXCEEDED')).toBe(422);
    expect(httpStatusFor('NOT_FOUND')).toBe(404);
    expect(httpStatusFor('MEDIA_TYPE_NOT_ALLOWED')).toBe(400);
    expect(httpStatusFor('INTERNAL_ERROR')).toBe(500);
    expect(httpStatusFor('SERVICE_UNAVAILABLE')).toBe(503);
    expect(errorMessage('POPULATION_EXCEEDED')).toBe('সংখ্যাটি বর্তমান জীবিত সংখ্যার চেয়ে বেশি হতে পারে না।');
    expect(errorMessage('POPULATION_EXCEEDED', 'en')).toBe(
      'The number cannot exceed the current population.',
    );
    expect(warningMessage('LATE_ENTRY', 'en')).toContain('late entry');
    expect(isErrorCode('NOT_FOUND')).toBe(true);
    expect(isErrorCode('NOPE')).toBe(false);
  });
});

describe('formatting (LocalizationGuide §3)', () => {
  const T = '\u2009';

  it('maps digits both ways', () => {
    expect(toBnDigits('2026-12-10')).toBe('২০২৬-১২-১০');
    expect(toLatnDigits('৳ ২,২৩,৪০০')).toBe('৳ 2,23,400');
  });

  it('formats money exactly like the LocalizationGuide table', () => {
    expect(formatMoney('223400', { dp: 0, numerals: 'BN' })).toBe(`৳${T}২,২৩,৪০০`);
    expect(formatMoney('223400', { dp: 0, numerals: 'LATN' })).toBe(`৳${T}2,23,400`);
    expect(formatMoney('223400', { dp: 0, grouping: 'INTL' })).toBe(`৳${T}223,400`);
    expect(formatMoney('12345678.5', { numerals: 'BN' })).toBe(`৳${T}১,২৩,৪৫,৬৭৮.৫০`);
    expect(formatMoney('12345678.5')).toBe(`৳${T}1,23,45,678.50`);
    expect(formatMoney('12345678.5', { grouping: 'INTL' })).toBe(`৳${T}12,345,678.50`);
    expect(formatMoney('-5000', { dp: 0, numerals: 'BN' })).toBe(`\u2212৳${T}৫,০০০`);
    expect(formatMoney('-0.001')).toBe(`৳${T}0.00`);
  });

  it('formats short lakh/crore amounts, numbers and kg', () => {
    expect(formatMoneyShort('223400', { numerals: 'BN' })).toBe(`৳${T}২.২৩ লাখ`);
    expect(formatMoneyShort('12300000', { numerals: 'BN' })).toBe(`৳${T}১.২৩ কোটি`);
    expect(formatMoneyShort('12300000', { lang: 'en' })).toBe(`৳${T}1.23 crore`);
    expect(formatMoneyShort('223400', { lang: 'en' })).toBe(`৳${T}2.23 lakh`);
    expect(formatMoneyShort('-5000')).toBe(`\u2212৳${T}5,000`);
    expect(formatNumber('0.5')).toBe('1');
    expect(formatNumber('-1234.5', { dp: 1 })).toBe('\u22121,234.5');
    expect(formatNumber('999')).toBe('999');
    expect(formatKg('1920', { numerals: 'BN' })).toBe('১,৯২০.০০০ কেজি');
    expect(formatKg('2.5', { lang: 'en', dp: 1 })).toBe('2.5 kg');
  });

  it('parses Bangla or Latin input to a decimal string, never a float', () => {
    expect(parseLocalizedDecimal('১,২৩,৪৫৬.৫০')).toBe('123456.5');
    expect(parseLocalizedDecimal(' 2.5 ')).toBe('2.5');
    expect(parseLocalizedDecimal('\u2212৫০০')).toBe('-500');
    expect(parseLocalizedDecimal('+7')).toBe('7');
    expect(parseLocalizedDecimal('0.1')).toBe('0.1');
    expect(parseLocalizedDecimal('1.2.3')).toBeNull();
    expect(parseLocalizedDecimal('abc')).toBeNull();
    expect(parseLocalizedDecimal('')).toBeNull();
  });
});
