import { isUnattended, shouldEscalate } from '../domain/escalation';

const at = (time: string): Date => new Date(`2026-12-28T${time}Z`);
const ALERT = {
  severity: 'CRITICAL',
  status: 'OPEN',
  acknowledgedAt: null,
  escalatedAt: null,
  firstSeenAt: at('08:00:00'),
  snoozedUntil: null,
} as const;

describe('escalation of critical alerts (FR-ALT-05)', () => {
  it('two hours after the alert, a minute of clock difference allowed', () => {
    expect(shouldEscalate(ALERT, at('09:58:59'))).toBe(false);
    expect(shouldEscalate(ALERT, at('09:59:00'))).toBe(true);
    expect(shouldEscalate(ALERT, at('15:00:00'))).toBe(true);
  });

  it('two hours after a snooze', () => {
    const snoozed = { ...ALERT, status: 'SNOOZED', snoozedUntil: at('11:00:00') } as const;
    expect(shouldEscalate(snoozed, at('10:00:00'))).toBe(false);
    expect(shouldEscalate(snoozed, at('13:00:00'))).toBe(true);
  });

  it.each([
    { severity: 'WARNING' as const },
    { status: 'RESOLVED' as const },
    { acknowledgedAt: at('08:01:00') },
    { escalatedAt: at('10:00:00') },
  ])('never with %j', (over) => {
    expect(isUnattended({ ...ALERT, ...over })).toBe(false);
    expect(shouldEscalate({ ...ALERT, ...over }, at('15:00:00'))).toBe(false);
  });
});
