import { type ErrorDetail } from '../../../shared/errors/domain-error';

/**
 * Account lockout (FR-USR-04, SecurityAndAccessControl §2.2): 5 consecutive failed logins lock the
 * account for 15 minutes. A wrong OTP and a wrong recovery code both count; a successful login resets
 * the counter. While locked, codes are refused without being checked or counted.
 */
export const LOCKOUT_MAX_FAILURES = 5;
export const LOCKOUT_SEC = 15 * 60;

export function isLocked(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

/** The lock that starts when the failure count reaches the limit. */
export function lockedUntilAfter(now: Date): Date {
  return new Date(now.getTime() + LOCKOUT_SEC * 1000);
}

/** ACCOUNT_LOCKED details: when the user may try again. */
export function lockDetails(until: Date): ErrorDetail[] {
  return [{ issue: 'lockedUntil', until: until.toISOString() }];
}
