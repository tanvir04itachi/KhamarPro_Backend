import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** A 6-digit OTP from the CSPRNG (SecurityAndAccessControl §2.1). */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/**
 * HMAC-SHA256 of the OTP, keyed with the server pepper and bound to its request id, so a stolen
 * otp_request table cannot be brute-forced offline and a hash cannot be replayed for another request.
 */
export function hashOtp(pepper: string, otpRequestId: string, code: string): string {
  return createHmac('sha256', pepper).update(`${otpRequestId}:${code}`).digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function sameDigest(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** An opaque 256-bit token such as "rt_…" (refresh). */
export function randomToken(prefix: string): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`;
}

/** Refresh tokens have 256 bits of entropy, so a plain SHA-256 is enough to store them. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
