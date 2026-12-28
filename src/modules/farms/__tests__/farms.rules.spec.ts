import { UnitStatus } from '@khamarpro/shared';

import { expectedVersion } from '../../../common/http/if-match';
import { isDecimalString } from '../../../common/validation/is-decimal-string';
import { sameContent } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { assertCapacity, bighaDecimalsOf, normalisedArea } from '../domain/unit.rules';
import { canChangeStatus, canStartCycle, nextStatuses } from '../domain/unit-status.rules';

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
  it('changes the idle statuses freely', () => {
    const idle: UnitStatus[] = ['CLEANING', 'RESTING', 'EMPTY', 'PREPARING', 'MAINTENANCE'];
    for (const from of idle) {
      expect([...nextStatuses(from)].sort()).toEqual(idle.filter((s) => s !== from).sort());
    }
  });

  it('leaves ACTIVE to batches: nobody sets it or leaves it by hand (B14)', () => {
    expect(Object.values(UnitStatus).filter((s) => canChangeStatus(s, 'ACTIVE'))).toEqual([]);
    expect(nextStatuses('ACTIVE')).toEqual([]);
  });

  it('starts a cycle from EMPTY or PREPARING, or beside a running batch', () => {
    expect(Object.values(UnitStatus).filter(canStartCycle).sort()).toEqual(['ACTIVE', 'EMPTY', 'PREPARING']);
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
