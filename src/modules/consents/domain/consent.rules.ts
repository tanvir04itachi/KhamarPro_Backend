import { type ConsentScope, consentScopes, type GranteeType, shareableScopes } from '@khamarpro/shared';

import { DomainError } from '../../../shared/errors/domain-error';

export const CONSENT_STATUSES = ['ACTIVE', 'EXPIRED', 'REVOKED'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export interface ConsentTerms {
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

export function consentStatus(c: ConsentTerms, now: Date): ConsentStatus {
  if (c.revokedAt) return 'REVOKED';
  return c.expiresAt && c.expiresAt <= now ? 'EXPIRED' : 'ACTIVE';
}

const GRANTEES: readonly string[] = ['DEALER', 'PROGRAMME', 'CONTRACT_COMPANY'] satisfies GranteeType[];

/** A tenant of this type can be given a consent. */
export const isGranteeType = (type: string | null): type is GranteeType =>
  type !== null && GRANTEES.includes(type);

/**
 * The scopes to store: in a fixed order, with those a partner always has. Throws for one that cannot be
 * shared with this kind of partner, and when nothing is left.
 */
export function checkedScopes(
  field: string,
  grantee: GranteeType,
  chosen: readonly ConsentScope[],
): ConsentScope[] {
  const allowed = shareableScopes(grantee);
  const refused = chosen.filter((s) => !allowed.includes(s));
  if (refused.length > 0) {
    throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notShareable', scopes: refused }]);
  }
  const scopes = consentScopes(grantee, chosen);
  if (scopes.length === 0) throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'required' }]);
  return scopes;
}
