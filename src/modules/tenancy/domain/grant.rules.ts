/**
 * Consultant access grants (FR-USR-06, wireframe W-13): time-limited and revocable, at most 90 days.
 * The web form proposes 7 days. A grant is "expiring soon" in its last 24 hours.
 */
export const GRANT_MAX_DAYS = 90;
export const GRANT_DEFAULT_DAYS = 7;
export const GRANT_EXPIRING_SOON_HOURS = 24;
export const GRANT_ROLES = ['VET'] as const;
export type GrantRole = (typeof GRANT_ROLES)[number];

export type GrantStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'REVOKED';

export function grantStatus(
  grant: { readonly expiresAt: Date; readonly revokedAt: Date | null },
  now: Date,
): GrantStatus {
  if (grant.revokedAt) return 'REVOKED';
  const left = grant.expiresAt.getTime() - now.getTime();
  if (left <= 0) return 'EXPIRED';
  return left <= GRANT_EXPIRING_SOON_HOURS * 60 * 60 * 1000 ? 'EXPIRING_SOON' : 'ACTIVE';
}

/** Null when the expiry is acceptable, else the reason (future, at most 90 days ahead). */
export function grantExpiryIssue(expiresAt: Date, now: Date): 'notInFuture' | 'tooLong' | null {
  if (expiresAt.getTime() <= now.getTime()) return 'notInFuture';
  if (expiresAt.getTime() - now.getTime() > GRANT_MAX_DAYS * 24 * 60 * 60 * 1000) return 'tooLong';
  return null;
}
