import { capabilitiesFor } from '@khamarpro/shared';

import { isNews, statusAt, visibleTypes } from '../domain/alert.rules';
import { dayToCheck } from '../domain/missing-entry';

describe('alert rules', () => {
  it('news is something the alert does not have yet', () => {
    expect(isNews('b', 'a,b')).toBe(false);
    expect(isNews('a,c', 'a,b')).toBe(true);
    expect(isNews('a', null)).toBe(true);
    expect(isNews(null, null)).toBe(false);
  });

  it('a snooze ends by itself', () => {
    const until = new Date('2026-12-28T10:00:00Z');
    const at = (time: string) => statusAt({ status: 'SNOOZED', snoozedUntil: until }, new Date(time));
    expect(at('2026-12-28T09:59:59Z')).toBe('SNOOZED');
    expect(at('2026-12-28T10:00:00Z')).toBe('OPEN');
  });

  it('nobody reads in an alert what their role may not read', () => {
    const accountant = visibleTypes(capabilitiesFor('ACCOUNTANT', { canViewFinance: true }));
    expect(accountant).toEqual(expect.arrayContaining(['MORTALITY_SPIKE', 'LOW_STOCK']));
    expect(accountant).not.toContain('NOTIFIABLE_DISEASE');
    expect(accountant).not.toContain('FCR_DRIFT');
    expect(accountant).toContain('WITHDRAWAL_CONFLICT');
    expect(visibleTypes(capabilitiesFor('OWNER', { canViewFinance: true }))).toHaveLength(12);
    expect(visibleTypes(capabilitiesFor('WORKER', { canViewFinance: false }))).toHaveLength(11);
  });
});

describe('dayToCheck: the cutoff of the daily entry', () => {
  // Dhaka is 6 hours ahead of UTC.
  it.each([
    ['20:00', '2026-12-28T13:00:00Z', null],
    ['20:00', '2026-12-28T14:00:00Z', '2026-12-28'],
    ['20:00', '2026-12-28T16:00:00Z', '2026-12-28'],
    ['20:00', '2026-12-28T17:00:00Z', null],
    ['20:30', '2026-12-28T14:00:00Z', null],
    ['20:30', '2026-12-28T15:00:00Z', '2026-12-28'],
    ['23:30', '2026-12-28T18:00:00Z', '2026-12-28'],
    ['00:00', '2026-12-28T18:00:00Z', '2026-12-29'],
  ])('%s at %s looks at %s', (cutoff, slot, day) => {
    expect(dayToCheck(cutoff, new Date(slot))?.toString() ?? null).toBe(day);
  });
});
