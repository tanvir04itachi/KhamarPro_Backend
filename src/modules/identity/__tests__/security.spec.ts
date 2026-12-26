import { generateKeyPairSync } from 'node:crypto';

import { founderRole } from '../domain/signup.rules';
import { generateOtpCode, hashOtp, hashToken, randomToken, sameDigest } from '../security/codes';
import { JwtError, signJwt, verifyJwt } from '../security/jwt';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const claims = { iss: 'khamarpro', aud: 'khamarpro-api', sub: 'user-1', iat: 1000, exp: 1900 };
const options = { kid: 'k1', issuer: 'khamarpro', audience: 'khamarpro-api', nowSec: 1500 };

const reason = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    if (error instanceof JwtError) return error.reason;
    throw error;
  }
  return 'ACCEPTED';
};

describe('OTP and token codes', () => {
  it('generates 6-digit codes', () => {
    for (let i = 0; i < 200; i++) expect(generateOtpCode()).toMatch(/^\d{6}$/);
  });

  it('binds the OTP hash to the pepper, the request and the code', () => {
    const base = hashOtp('pepper', 'otp-1', '123456');
    expect(sameDigest(base, hashOtp('pepper', 'otp-1', '123456'))).toBe(true);
    expect(sameDigest(base, hashOtp('pepper', 'otp-2', '123456'))).toBe(false);
    expect(sameDigest(base, hashOtp('other', 'otp-1', '123456'))).toBe(false);
    expect(sameDigest(base, hashOtp('pepper', 'otp-1', '123457'))).toBe(false);
    expect(sameDigest(base, '')).toBe(false);
  });

  it('makes unique, prefixed refresh tokens and hashes them deterministically', () => {
    const a = randomToken('rt_');
    expect(a).toMatch(/^rt_[A-Za-z0-9_-]{43}$/);
    expect(randomToken('rt_')).not.toBe(a);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('RS256 JWT', () => {
  const token = signJwt(claims, keys.privateKey, 'k1');

  it('round-trips the claims', () => {
    expect(verifyJwt(token, keys.publicKey, options)).toEqual(claims);
  });

  it('rejects expiry, audience, key and kid problems', () => {
    expect(reason(() => verifyJwt(token, keys.publicKey, { ...options, nowSec: 1900 }))).toBe('EXPIRED');
    expect(reason(() => verifyJwt(token, keys.publicKey, { ...options, audience: 'x' }))).toBe(
      'WRONG_AUDIENCE',
    );
    expect(reason(() => verifyJwt(token, other.publicKey, options))).toBe('BAD_SIGNATURE');
    expect(reason(() => verifyJwt(token, keys.publicKey, { ...options, kid: 'k2' }))).toBe('MALFORMED');
  });

  it('rejects a tampered payload and alg none', () => {
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'admin' })).toString('base64url');
    expect(reason(() => verifyJwt(`${h}.${forged}.${s}`, keys.publicKey, options))).toBe('BAD_SIGNATURE');
    const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'k1' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    expect(reason(() => verifyJwt(`${none}.${body}.`, keys.publicKey, options))).toBe('MALFORMED');
    expect(reason(() => verifyJwt('not-a-jwt', keys.publicKey, options))).toBe('MALFORMED');
  });
});

describe('founderRole', () => {
  it('maps the signup tenant type to the founder role', () => {
    expect(founderRole('FARM')).toBe('OWNER');
    expect(founderRole('DEALER')).toBe('DEALER_ADMIN');
    expect(founderRole('PROGRAMME')).toBe('PROGRAMME_MANAGER');
  });
});
