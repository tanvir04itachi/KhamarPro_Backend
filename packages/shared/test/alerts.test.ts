import { describe, expect, it } from 'vitest';

import { mortalitySpike } from '../src';

const POULTRY = { dailyPctAbove: '0.5', averageMultiplier: '2' };
const day = (deaths: number, daysBefore: number[] | null = null, aliveAtStart = 1000) => ({
  deaths,
  aliveAtStart,
  daysBefore,
});

describe('mortalitySpike (DomainModel §6)', () => {
  it('is above the percentage of the animals alive that morning, not at it', () => {
    expect(mortalitySpike(day(5), POULTRY)).toBeNull();
    const spike = mortalitySpike(day(6), POULTRY);
    expect(spike?.above).toEqual(['PCT']);
    expect(spike?.pct.toFixed(2)).toBe('0.60');
    expect(spike?.average).toBeNull();
    expect(mortalitySpike(day(5, null, 990), POULTRY)?.above).toEqual(['PCT']);
  });

  it('is above the multiple of the days before, not at it', () => {
    expect(mortalitySpike(day(4, [2, 2, 2]), POULTRY)).toBeNull();
    const spike = mortalitySpike(day(5, [2, 2, 2]), POULTRY);
    expect(spike?.above).toEqual(['AVERAGE']);
    expect(spike?.average?.toFixed(1)).toBe('2.0');
    expect(mortalitySpike(day(9, [2, 2, 2]), POULTRY)?.above).toEqual(['PCT', 'AVERAGE']);
  });

  it('does not take a single death for a multiple of nearly nothing', () => {
    expect(mortalitySpike(day(1, [0, 0, 0]), POULTRY)).toBeNull();
    expect(mortalitySpike(day(2, [1, 0, 1]), POULTRY)).toBeNull();
    expect(mortalitySpike(day(3, [1, 1, 1]), POULTRY)?.above).toEqual(['AVERAGE']);
  });

  it('knows no average for fish, and nothing without deaths or animals', () => {
    expect(mortalitySpike(day(3, [1, 1, 1]), { dailyPctAbove: '0.3' })).toBeNull();
    expect(mortalitySpike(day(4, [1, 1, 1]), { dailyPctAbove: '0.3' })?.above).toEqual(['PCT']);
    expect(mortalitySpike(day(0, [1, 1, 1]), POULTRY)).toBeNull();
    expect(mortalitySpike(day(3, null, 0), POULTRY)).toBeNull();
  });
});
