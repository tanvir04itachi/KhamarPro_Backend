import { type Role } from '@khamarpro/shared';

import { type FarmAccess } from '../../../common/auth';
import { channelsFor, isRecipient } from '../domain/delivery.policy';
import { monthOf, monthRange } from '../domain/month';
import { EVERYTHING, wants } from '../domain/preferences';
import { quietUntil } from '../domain/quiet-hours';

const FARM = '0193d000-0000-7000-8000-00000000000a';
const UNIT = '0193d000-0000-7000-8000-0000000000b1';
const ALL: FarmAccess = { all: true };
const only = (units: 'ALL' | string[]): FarmAccess => ({
  all: false,
  farms: new Map([[FARM, units === 'ALL' ? units : new Set(units)]]),
});
const person = (role: Role, farmAccess: FarmAccess = ALL) => ({
  member: { tenantId: 't', tenantType: 'FARM' as const, role, canViewFinance: false, farmAccess },
});
const SPIKE = { type: 'MORTALITY_SPIKE', severity: 'CRITICAL', farmId: FARM, unitId: UNIT } as const;
const FEED = { ...SPIKE, type: 'FEED_DEVIATION', severity: 'WARNING' } as const;

describe('isRecipient', () => {
  it.each([
    ['OWNER', true, true, true],
    ['MANAGER', true, true, true],
    ['WORKER', true, true, false],
    ['VET', true, false, false],
    ['ACCOUNTANT', false, false, false],
    ['CONTRACT_OFFICER', false, false, false],
  ] as const)('%s: critical %s, warning %s, escalated %s', (role, critical, warning, escalated) => {
    expect(isRecipient(person(role), SPIKE, 'RAISED')).toBe(critical);
    expect(isRecipient(person(role), FEED, 'RAISED')).toBe(warning);
    expect(isRecipient(person(role), SPIKE, 'ESCALATED')).toBe(escalated);
  });

  it('only about places the person may see', () => {
    const told = (access: FarmAccess, unitId: string | null = UNIT) =>
      isRecipient(person('WORKER', access), { ...SPIKE, unitId }, 'RAISED');
    expect(told(only('ALL'))).toBe(true);
    expect(told(only([UNIT]))).toBe(true);
    expect(told(only([FARM]))).toBe(false);
    expect(told(only([FARM]), null)).toBe(true);
    expect(told({ all: false, farms: new Map() })).toBe(false);
  });
});

describe('channelsFor', () => {
  const now = new Date('2026-12-28T00:00:00Z');
  const daysAgo = (n: number): Date => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
  const both = { push: true, sms: true };
  const alert = (
    severity: 'CRITICAL' | 'WARNING' | 'INFO',
    type: 'LOW_STOCK' | 'VACCINATION_DUE' = 'LOW_STOCK',
  ) => ({ type, severity }) as const;

  it.each([
    ['critical: both', alert('CRITICAL'), both, [0], ['PUSH', 'SMS']],
    ['critical without a device', alert('CRITICAL'), both, [], ['SMS']],
    ['critical, SMS not wanted', alert('CRITICAL'), { push: true, sms: false }, [0], ['PUSH']],
    ['warning: push only', alert('WARNING'), both, [7], ['PUSH']],
    ['warning, one of two devices in use', alert('WARNING'), both, [30, 1], ['PUSH']],
    ['warning, a device not seen for a week', alert('WARNING'), both, [7.1], ['PUSH', 'SMS']],
    ['warning without a device', alert('WARNING'), both, [], ['SMS']],
    ['warning, push not wanted', alert('WARNING'), { push: false, sms: true }, [0], ['SMS']],
    ['info: never an SMS', alert('INFO'), both, [], []],
    ['a vaccination, though it is info', alert('INFO', 'VACCINATION_DUE'), both, [], ['SMS']],
    ['nothing wanted', alert('CRITICAL'), { push: false, sms: false }, [0], []],
  ] as const)('%s', (_name, subject, wanted, seen, channels) => {
    expect(channelsFor(subject, wanted, seen.map(daysAgo), true, now)).toEqual(channels);
    expect(channelsFor(subject, wanted, seen.map(daysAgo), false, now)).toEqual(
      channels.filter((c) => c !== 'SMS'),
    );
  });
});

describe('quietUntil', () => {
  const night = { start: '22:00', end: '06:30' };
  // Dhaka is 6 hours ahead of UTC.
  it.each([
    [night, '2026-12-27T15:59:59Z', null],
    [night, '2026-12-27T16:00:00Z', '2026-12-28T00:30:00.000Z'],
    [night, '2026-12-27T19:12:34Z', '2026-12-28T00:30:00.000Z'],
    [night, '2026-12-28T00:29:59Z', '2026-12-28T00:30:00.000Z'],
    [night, '2026-12-28T00:30:00Z', null],
    [{ start: '13:00', end: '14:00' }, '2026-12-28T07:30:00Z', '2026-12-28T08:00:00.000Z'],
    [{ start: '13:00', end: '14:00' }, '2026-12-28T08:00:00Z', null],
    [{ start: '00:00', end: '00:00' }, '2026-12-28T07:30:00Z', null],
    [null, '2026-12-27T19:00:00Z', null],
  ])('%j at %s: %s', (hours, now, until) => {
    expect(quietUntil(hours, new Date(now))?.toISOString() ?? null).toBe(until);
  });
});

it('a switch turns a channel off for every type', () => {
  const types = { LOW_STOCK: { push: false, sms: true } };
  expect(wants(EVERYTHING, 'LOW_STOCK')).toEqual({ push: true, sms: true });
  expect(wants({ push: true, sms: true, types }, 'LOW_STOCK')).toEqual({ push: false, sms: true });
  expect(wants({ push: true, sms: false, types }, 'LOW_STOCK')).toEqual({ push: false, sms: false });
  expect(wants({ push: true, sms: false, types }, 'EXPIRY')).toEqual({ push: true, sms: false });
});

it('a month is one in Dhaka', () => {
  expect(monthOf(new Date('2026-12-31T17:59:59Z'))).toBe('2026-12');
  expect(monthOf(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01');
  const range = (month: string) => Object.values(monthRange(month)).map((d: Date) => d.toISOString());
  expect(range('2026-12')).toEqual(['2026-11-30T18:00:00.000Z', '2026-12-31T18:00:00.000Z']);
  expect(range('2027-02')).toEqual(['2027-01-31T18:00:00.000Z', '2027-02-28T18:00:00.000Z']);
});
