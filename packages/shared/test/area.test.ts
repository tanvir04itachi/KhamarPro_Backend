import { describe, expect, it } from 'vitest';

import { areaToSqm, DEFAULT_BIGHA_DECIMALS } from '../src';

describe('areaToSqm (FR-FRM-03, DomainModel §5.10)', () => {
  it.each([
    ['50', 'DECIMAL', '2023.430'],
    ['1200', 'SQFT', '111.484'],
    ['1', 'BIGHA', '1335.464'],
    ['12.5', 'SQM', '12.500'],
    ['0.404686', 'HECTARE', '4046.860'],
    ['0', 'SQM', '0.000'],
  ] as const)('%s %s = %s sqm', (value, unit, expected) => {
    expect(areaToSqm(value, unit).toFixed(3)).toBe(expected);
  });

  it('uses the regional bigha', () => {
    expect(DEFAULT_BIGHA_DECIMALS).toBe(33);
    expect(areaToSqm('2', 'BIGHA', 30).toFixed(3)).toBe('2428.116');
    expect(() => areaToSqm('2', 'BIGHA', 0)).toThrow(RangeError);
  });

  it('refuses negative areas', () => {
    expect(() => areaToSqm('-1', 'SQM')).toThrow(RangeError);
  });
});
