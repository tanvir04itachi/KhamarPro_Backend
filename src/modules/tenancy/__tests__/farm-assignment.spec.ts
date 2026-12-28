import { type UnitPlace } from '../../farms';
import { farmAssignments } from '../domain/farm-assignment';

const PLACES: ReadonlyMap<string, UnitPlace> = new Map([
  ['u1', { farmId: 'f1', deleted: false }],
  ['u2', { farmId: 'f1', deleted: false }],
  ['gone', { farmId: 'f2', deleted: true }],
]);

describe('farmAssignments (FR-USR-02)', () => {
  it('opens a farm whole unless some of its units were chosen', () => {
    expect(farmAssignments(['f1', 'f3'], ['u1', 'u2'], PLACES)).toEqual([
      { farmId: 'f1', unitId: 'u1' },
      { farmId: 'f1', unitId: 'u2' },
      { farmId: 'f3', unitId: null },
    ]);
  });

  it('never widens a unit limit to the whole farm when the unit is deleted', () => {
    expect(farmAssignments(['f2'], ['gone'], PLACES)).toEqual([]);
  });

  it('ignores units of farms that are not listed', () => {
    expect(farmAssignments(['f3'], ['u1'], PLACES)).toEqual([{ farmId: 'f3', unitId: null }]);
  });
});
