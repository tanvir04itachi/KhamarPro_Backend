import { createHash } from 'node:crypto';

import { type RequestContext } from '../../../common/auth';

export interface PullPosition {
  readonly seq: bigint;
  readonly scope: string;
}

const PATTERN = /^s_([0-9a-f]{15})(?:\.([0-9a-f]{12}))?$/;

export const seqText = (seq: bigint): string => `s_${seq.toString(16).padStart(15, '0')}`;

/** Opaque to the device: where it stands in the feed and for which access that holds. */
export const encodeToken = (p: PullPosition): string => `${seqText(p.seq)}.${p.scope}`;

/** Null for anything that is not a token. One without a scope (serverToken) matches no access. */
export function decodeToken(token: string): PullPosition | null {
  const match = PATTERN.exec(token);
  return match ? { seq: BigInt(`0x${match[1] ?? '0'}`), scope: match[2] ?? '' } : null;
}

/**
 * Fingerprint of what the user may read. Rows that became visible with a new role or farm have old
 * numbers, so a token from before the change would miss them: the device then starts again.
 */
export function scopeOf(tenants: readonly RequestContext[], entities: readonly string[]): string {
  const seen = tenants.map((t) => ({
    tenant: t.tenantId,
    role: t.role,
    capabilities: [...t.capabilities].sort(),
    farms: t.farmAccess.all
      ? 'ALL'
      : [...t.farmAccess.farms]
          .map(([id, units]) => `${id}:${units === 'ALL' ? units : [...units].sort().join()}`)
          .sort(),
  }));
  return createHash('sha256')
    .update(JSON.stringify([[...entities].sort(), seen]))
    .digest('hex')
    .slice(0, 12);
}
