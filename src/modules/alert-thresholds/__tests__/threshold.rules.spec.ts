import { type SpeciesGroup } from '@prisma/client';

import { type AlertRule } from '../../catalog';
import { paramIssue, resolve, rulesFor, spikeRuleOf, usableParams } from '../domain/threshold.rules';

const rule = (over: Partial<AlertRule> = {}): AlertRule => ({
  type: 'MORTALITY_SPIKE',
  group: 'POULTRY',
  severity: 'CRITICAL',
  dedupeHours: 24,
  params: { dailyPctAbove: '0.5', averageMultiplier: '2', averageDays: 3 },
  checklist: [],
  suggestions: [],
  ...over,
});

describe('alert thresholds (SRS §8.7, FR-ALT-13)', () => {
  it('batch before farm before tenant before template before platform, each parameter by itself', () => {
    const effective = resolve(rule(), [
      { level: 'TEMPLATE', params: { dailyPctAbove: '0.6', averageDays: 5 } },
      { level: 'TENANT', params: {} },
      { level: 'FARM', params: { dailyPctAbove: '0.8' } },
      { level: 'BATCH', params: { averageMultiplier: '3' } },
    ]);
    expect(effective.params).toEqual({ dailyPctAbove: '0.8', averageMultiplier: '3', averageDays: 5 });
    expect(effective.level).toBe('BATCH');
    expect(effective.layers.map((l) => l.level)).toEqual(['PLATFORM', 'TEMPLATE', 'FARM', 'BATCH']);
    expect(resolve(rule(), []).level).toBe('PLATFORM');
  });

  it('a level counts only for what the rule of the species has', () => {
    const fish = resolve(rule({ group: 'FISH', params: { dailyPctAbove: '0.3', anyMassMortality: true } }), [
      { level: 'FARM', params: { averageMultiplier: '3' } },
    ]);
    expect(fish).toMatchObject({ params: { dailyPctAbove: '0.3' }, level: 'PLATFORM' });
    expect(spikeRuleOf(fish)).toEqual({ dailyPctAbove: '0.3' });
  });

  it('a species takes its own rule, else the one for all; types without an evaluator are left out', () => {
    const rules = [
      rule(),
      rule({ group: 'FISH' }),
      rule({ type: 'FCR_DRIFT', group: null }),
      rule({ type: 'PRICE_MOVE', group: null }),
    ];
    const typesOf = (group: SpeciesGroup | null) => rulesFor(rules, group).map((r) => `${r.type}:${r.group}`);
    expect(typesOf('POULTRY')).toEqual(['MORTALITY_SPIKE:POULTRY', 'FCR_DRIFT:null']);
    expect(typesOf('FISH')).toEqual(['MORTALITY_SPIKE:FISH', 'FCR_DRIFT:null']);
    expect(typesOf(null)).toHaveLength(3);
  });

  it.each([
    ['FEED_DEVIATION', 'deviationPctAbove', '12.5', null],
    ['FEED_DEVIATION', 'deviationPctAbove', '100', null],
    ['FEED_DEVIATION', 'deviationPctAbove', '100.01', 'invalid'],
    ['FEED_DEVIATION', 'deviationPctAbove', '0', 'invalid'],
    ['FEED_DEVIATION', 'deviationPctAbove', '-1', 'invalid'],
    ['FEED_DEVIATION', 'deviationPctAbove', 12.5, 'invalid'],
    ['FEED_DEVIATION', 'other', '1', 'notSupported'],
    ['FEED_DEVIATION', 'toString', '1', 'notSupported'],
    ['MISSING_ENTRY', 'cutoff', '19:30', null],
    ['MISSING_ENTRY', 'cutoff', '24:00', 'invalid'],
    ['VACCINATION_DUE', 'daysBefore', 1, null],
    ['VACCINATION_DUE', 'daysBefore', 0, 'invalid'],
    ['VACCINATION_DUE', 'daysBefore', 1.5, 'invalid'],
    ['PRICE_MOVE', 'changePctAbove', '5', 'notSupported'],
  ] as const)('%s %s = %s is %s', (type, name, value, issue) => {
    expect(paramIssue(type, name, value)).toBe(issue);
  });

  it('leaves out what a stored value should not hold', () => {
    expect(usableParams('LOW_STOCK', { feedDaysBelow: '5', x: 1 })).toEqual({ feedDaysBelow: '5' });
    expect(usableParams('LOW_STOCK', { feedDaysBelow: 'many' })).toEqual({});
    expect(usableParams('LOW_STOCK', null)).toEqual({});
  });
});
