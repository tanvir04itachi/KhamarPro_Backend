import { describe, expect, it } from 'vitest';

import { batchStageAt, curveTargetAt, deviationPct, placementCost } from '../src';

const at = (day: number): string | null =>
  curveTargetAt(
    [
      { day: 14, value: '480' },
      { day: 0, value: '42' },
      { day: 7, value: null },
      { day: 21, value: '950' },
    ],
    day,
  )?.toFixed(2) ?? null;

describe('deviationPct (FR-SMP-02)', () => {
  it('is positive above and negative below the target', () => {
    expect(deviationPct('980', '950')?.toFixed(2)).toBe('3.16');
    expect(deviationPct('760', '950')?.toFixed(2)).toBe('-20.00');
    expect(deviationPct('980', '0')).toBeNull();
  });
});

describe('curveTargetAt (DomainModel §5.11)', () => {
  it('returns given days, draws a straight line between them and skips unknown values', () => {
    expect([at(0), at(14), at(21)]).toEqual(['42.00', '480.00', '950.00']);
    expect(at(18)).toBe('748.57');
    expect(at(7)).toBe('261.00');
  });

  it('never extrapolates', () => {
    expect(at(22)).toBeNull();
    expect(curveTargetAt([{ day: 7, value: '0.90' }], 3)).toBeNull();
    expect(curveTargetAt([], 3)).toBeNull();
  });
});

describe('batchStageAt (FR-BAT-04)', () => {
  const phases = [
    { code: 'STARTER', fromDay: 0, toDay: 14 },
    { code: 'GROWER', fromDay: 15, toDay: 28 },
    { code: 'FINISHER', fromDay: 29, toDay: null },
  ];
  it.each([
    [0, 'BROODING'],
    [14, 'BROODING'],
    [15, 'GROWING'],
    [28, 'GROWING'],
    [29, 'FINISHING'],
    [90, 'FINISHING'],
  ])('day %i is %s', (day, stage) => {
    expect(batchStageAt(phases, day)).toBe(stage);
  });

  it('is unknown without phases or for an unknown phase', () => {
    expect(batchStageAt([], 5)).toBeNull();
    expect(batchStageAt([{ code: 'X', fromDay: 0, toDay: null }], 5)).toBeNull();
  });
});

it('adds up the placement cost (FR-BAT-02)', () => {
  expect(placementCost(1000, '40.00', ['800.00', '0.50']).toFixed(2)).toBe('40800.50');
  expect(placementCost(1000, '0').toFixed(2)).toBe('0.00');
});
