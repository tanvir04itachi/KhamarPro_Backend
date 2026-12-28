import { UnitStatus } from '@khamarpro/shared';

import { expectedVersion } from '../../../common/http/if-match';
import { isDecimalString } from '../../../common/validation/is-decimal-string';
import { DomainError } from '../../../shared/errors/domain-error';
import { assertCapacity, bighaDecimalsOf, normalisedArea } from '../domain/unit.rules';
import { canChangeStatus, endsCycle, nextStatuses } from '../domain/unit-status.rules';
import { sameContent } from '../services/create-once';

const detailsOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.details;
    throw e;
  }
  return null;
};

describe('unit status (FR-FRM-05)', () => {
  it('follows the W-10 cycle', () => {
    const cycle: UnitStatus[] = ['EMPTY', 'PREPARING', 'ACTIVE', 'CLEANING', 'RESTING', 'EMPTY'];
    for (let i = 1; i < cycle.length; i += 1) {
      expect(canChangeStatus(cycle[i - 1] as UnitStatus, cycle[i] as UnitStatus)).toBe(true);
    }
  });

  it('enters ACTIVE only from EMPTY or PREPARING', () => {
    const into = Object.values(UnitStatus).filter((s) => canChangeStatus(s, 'ACTIVE'));
    expect(into.sort()).toEqual(['EMPTY', 'PREPARING']);
  });

  it('leaves ACTIVE to any idle status but PREPARING, and that ends the cycle', () => {
    expect([...nextStatuses('ACTIVE')].sort()).toEqual(['CLEANING', 'EMPTY', 'MAINTENANCE', 'RESTING']);
    expect(endsCycle('ACTIVE', 'CLEANING')).toBe(true);
    expect(endsCycle('CLEANING', 'RESTING')).toBe(false);
    expect(endsCycle('PREPARING', 'ACTIVE')).toBe(false);
  });
});

describe('unit area and capacity (FR-FRM-03, FR-FRM-04)', () => {
  it('normalises to m² with 3 decimals and the regional bigha', () => {
    expect(normalisedArea({ value: '50', unit: 'DECIMAL' }, '33')).toBe('2023.430');
    expect(normalisedArea({ value: '1', unit: 'BIGHA' }, '30')).toBe('1214.058');
  });

  it('refuses an area that rounds to nothing or does not fit', () => {
    expect(detailsOf(() => normalisedArea({ value: '0.001', unit: 'SQFT' }, '33'))).toEqual([
      { field: 'area.value', issue: 'min' },
    ]);
    expect(detailsOf(() => normalisedArea({ value: '999999999', unit: 'HECTARE' }, '33'))).toEqual([
      { field: 'area.value', issue: 'max' },
    ]);
  });

  it.each([
    [{ bighaDecimals: 30 }, '30'],
    [{ bighaDecimals: '32.5' }, '32.5'],
    [{ bighaDecimals: 0 }, '33'],
    [{ bighaDecimals: 'x' }, '33'],
    [{}, '33'],
    [null, '33'],
  ])('reads bighaDecimals from %j', (settings, expected) => {
    expect(bighaDecimalsOf(settings)).toBe(expected);
  });

  it('needs a capacity for a shed only', () => {
    expect(detailsOf(() => assertCapacity('SHED', null))).toEqual([
      { field: 'capacity', issue: 'requiredForShed' },
    ]);
    expect(detailsOf(() => assertCapacity('POND', null))).toBeNull();
  });
});

describe('request helpers', () => {
  it('takes the version from If-Match or the body', () => {
    expect(expectedVersion('"3"', undefined)).toBe(3);
    expect(expectedVersion('W/"3"', 3)).toBe(3);
    expect(expectedVersion(undefined, 4)).toBe(4);
    expect(detailsOf(() => expectedVersion(undefined, undefined))).toEqual([
      { field: 'version', issue: 'required' },
    ]);
    expect(detailsOf(() => expectedVersion('*', 1))).toEqual([{ field: 'If-Match', issue: 'isVersion' }]);
    expect(detailsOf(() => expectedVersion('2', 1))).toEqual([
      { field: 'version', issue: 'ifMatchMismatch' },
    ]);
  });

  it('checks decimal strings by scale and range', () => {
    const rule = { scale: 3, min: '0', exclusiveMin: true, max: '100' };
    expect(['0.001', '100', '12.5'].every((v) => isDecimalString(v, rule))).toBe(true);
    expect(['0', '-1', '100.001', '1.2345', '1e3', '১২', '', 12].some((v) => isDecimalString(v, rule))).toBe(
      false,
    );
  });

  it('compares content whatever the key order', () => {
    expect(sameContent({ a: 1, b: { c: [1], d: null } }, { b: { d: null, c: [1] }, a: 1 })).toBe(true);
    expect(sameContent({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});
