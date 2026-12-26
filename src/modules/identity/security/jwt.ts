import { type KeyObject, sign, verify } from 'node:crypto';

/**
 * Minimal RS256 JWT (SecurityAndAccessControl §2.3). Only RS256 with a known `kid` is accepted, so the
 * classic "alg: none" and HS256-with-public-key confusions cannot happen.
 */
export interface JwtClaims {
  readonly iss: string;
  readonly aud: string;
  readonly sub: string;
  readonly iat: number;
  readonly exp: number;
  readonly [claim: string]: unknown;
}

export type JwtFailure = 'MALFORMED' | 'BAD_SIGNATURE' | 'WRONG_AUDIENCE' | 'EXPIRED';

export class JwtError extends Error {
  constructor(readonly reason: JwtFailure) {
    super(`JWT rejected: ${reason}`);
    this.name = 'JwtError';
  }
}

const b64 = (value: string | Buffer): string => Buffer.from(value).toString('base64url');

export function signJwt(claims: JwtClaims, key: KeyObject, kid: string): string {
  const header = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payload = b64(JSON.stringify(claims));
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), key);
  return `${header}.${payload}.${b64(signature)}`;
}

function parseJson(part: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new JwtError('MALFORMED');
}

export interface VerifyOptions {
  readonly kid: string;
  readonly issuer: string;
  readonly audience: string;
  readonly nowSec: number;
}

/** Verifies signature, issuer, audience and expiry; returns the claims or throws JwtError. */
export function verifyJwt(token: string, key: KeyObject, options: VerifyOptions): JwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new JwtError('MALFORMED');
  const [header = '', payload = '', signature = ''] = parts;
  const head = parseJson(header);
  if (head['alg'] !== 'RS256' || head['kid'] !== options.kid) throw new JwtError('MALFORMED');
  const valid = verify(
    'sha256',
    Buffer.from(`${header}.${payload}`),
    key,
    Buffer.from(signature, 'base64url'),
  );
  if (!valid) throw new JwtError('BAD_SIGNATURE');
  const claims = parseJson(payload);
  const { iss, aud, sub, iat, exp } = claims;
  if (typeof sub !== 'string' || typeof iat !== 'number' || typeof exp !== 'number') {
    throw new JwtError('MALFORMED');
  }
  if (iss !== options.issuer || aud !== options.audience) throw new JwtError('WRONG_AUDIENCE');
  if (exp <= options.nowSec) throw new JwtError('EXPIRED');
  return claims as JwtClaims;
}
