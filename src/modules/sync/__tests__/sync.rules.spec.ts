import { capabilitiesFor } from '@khamarpro/shared';

import { type FarmAccess, type RequestContext } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';
import { changedSince, columnsOf } from '../domain/field-merge';
import { assertParentPlace, idIn, omit } from '../domain/payload';
import { decodeToken, encodeToken, scopeOf, seqText } from '../domain/sync-token';

const FARM = '01900000-0000-7000-8000-00000000000f';
const UNIT = '01900000-0000-7000-8000-00000000000a';

const ctx = (over: Partial<RequestContext> = {}): RequestContext => ({
  userId: 'u',
  sessionId: 's',
  deviceId: 'd',
  tenantId: 't',
  tenantType: 'FARM',
  role: 'WORKER',
  capabilities: capabilitiesFor('WORKER', { canViewFinance: false }),
  farmAccess: { all: false, farms: new Map([[FARM, 'ALL' as const]]) },
  lang: 'bn',
  ...over,
});

const codeOf = (fn: () => void): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof DomainError ? e.code : 'other';
  }
};

describe('field merge (SyncProtocol §6.1)', () => {
  it('finds the columns behind a field', () => {
    expect(columnsOf('initialAvgWeightKg')).toEqual(['initial_avg_weight_kg']);
    expect(columnsOf('geo', { geo: ['geo_lat', 'geo_lng'] })).toEqual(['geo_lat', 'geo_lng']);
    // A field name from the device must not reach the prototype.
    expect(columnsOf('constructor', {})).toEqual(['constructor']);
  });

  const record = { version: 4, fields: { name: 2, district: 4 } };

  it('tells which columns others changed after the base version', () => {
    const since = changedSince(record, 2, new Set());
    expect(since.byOthers).toBe(true);
    expect(since.column('name')).toBe(false);
    expect(since.column('district')).toBe(true);
    expect(since.column('address')).toBe(false);
    expect(since.column('*')).toBe(true);
  });

  it('does not take the changes of the device itself for a conflict', () => {
    expect(changedSince(record, 2, new Set([3, 4]))).toMatchObject({ byOthers: false });
    const mixed = changedSince(record, 1, new Set([2]));
    expect(mixed.column('name')).toBe(false);
    expect(mixed.column('district')).toBe(true);
  });

  it('sees nothing new at the current version, or behind it after a restore', () => {
    expect(changedSince(record, 4, new Set()).byOthers).toBe(false);
    expect(changedSince(record, 9, new Set()).byOthers).toBe(false);
  });
});

describe('pull token', () => {
  it('survives a round trip and refuses anything else', () => {
    expect(seqText(324257n)).toBe('s_00000000004f2a1');
    const scope = 'a1b2c3d4e5f6';
    expect(decodeToken(encodeToken({ seq: 324257n, scope }))).toEqual({ seq: 324257n, scope });
    expect(decodeToken(seqText(5n))).toEqual({ seq: 5n, scope: '' });
    for (const bad of ['', '5', 's_', 's_xyz', `${seqText(1n)}.`, `${seqText(1n)}.ZZZ`]) {
      expect(decodeToken(bad)).toBeNull();
    }
  });

  it('changes with anything that changes what the user may read', () => {
    const base = scopeOf([ctx()], ['farm', 'unit']);
    expect(scopeOf([ctx()], ['unit', 'farm'])).toBe(base);
    const oneUnit: FarmAccess = { all: false, farms: new Map([[FARM, new Set([UNIT])]]) };
    const others = [
      scopeOf([], ['farm', 'unit']),
      scopeOf([ctx()], ['farm', 'unit', 'batch']),
      scopeOf([ctx({ farmAccess: oneUnit })], ['farm', 'unit']),
      scopeOf([ctx({ farmAccess: { all: true } })], ['farm', 'unit']),
      scopeOf([ctx({ role: 'MANAGER' })], ['farm', 'unit']),
      scopeOf(
        [ctx({ capabilities: capabilitiesFor('MANAGER', { canViewFinance: true }) })],
        ['farm', 'unit'],
      ),
      scopeOf([ctx(), ctx({ tenantId: 't2' })], ['farm', 'unit']),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });
});

describe('payload helpers', () => {
  it('reads ids and leaves fields out', () => {
    expect(idIn({ farmId: FARM.toUpperCase() }, 'farmId')).toBe(FARM);
    expect(codeOf(() => idIn({ farmId: 5 }, 'farmId'))).toBe('VALIDATION_FAILED');
    expect(omit({ a: 1, b: 2 }, ['b'])).toEqual({ a: 1 });
  });

  it('tells a parent that is missing from one that is deleted or not assigned', () => {
    const at = (farmId: string, unitId: string | null, deleted = false) => ({ farmId, unitId, deleted });
    expect(codeOf(() => assertParentPlace(ctx(), 'farmId', at(FARM, null)))).toBeNull();
    expect(codeOf(() => assertParentPlace(ctx(), 'farmId', null))).toBe('PARENT_MISSING');
    expect(codeOf(() => assertParentPlace(ctx(), 'farmId', at(FARM, null, true)))).toBe('NOT_FOUND');
    expect(codeOf(() => assertParentPlace(ctx(), 'farmId', at(UNIT, null)))).toBe('FORBIDDEN_FARM');
    const limited = ctx({ farmAccess: { all: false, farms: new Map([[FARM, new Set(['other'])]]) } });
    expect(codeOf(() => assertParentPlace(limited, 'unitId', at(FARM, UNIT)))).toBe('FORBIDDEN_FARM');
  });
});
