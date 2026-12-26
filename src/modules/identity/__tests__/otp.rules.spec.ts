import { OTP_MAX_ATTEMPTS, type OtpRequestCounts, otpRetryAfterSec, otpUsability } from '../domain/otp.rules';

const NOW = new Date('2026-12-26T06:00:00Z');
const ago = (sec: number): Date => new Date(NOW.getTime() - sec * 1000);
const none: OtpRequestCounts = {
  forMobile: 0,
  forIp: 0,
  lastForMobileAt: null,
  oldestForMobileAt: null,
  oldestForIpAt: null,
};

describe('otpRetryAfterSec (APIEndpoint §35)', () => {
  it('lets the first OTP through', () => {
    expect(otpRetryAfterSec(none, NOW)).toBe(0);
  });

  it('makes the caller wait 60 s between OTPs for one number', () => {
    const counts = { ...none, forMobile: 1, lastForMobileAt: ago(20), oldestForMobileAt: ago(20) };
    expect(otpRetryAfterSec(counts, NOW)).toBe(40);
    expect(otpRetryAfterSec({ ...counts, lastForMobileAt: ago(61) }, NOW)).toBe(0);
  });

  it('allows 3 per number per 10 minutes, until the oldest leaves the window', () => {
    const counts = { ...none, forMobile: 3, lastForMobileAt: ago(120), oldestForMobileAt: ago(500) };
    expect(otpRetryAfterSec(counts, NOW)).toBe(100);
  });

  it('allows 10 per IP per hour', () => {
    const counts = { ...none, forIp: 10, oldestForIpAt: ago(3000) };
    expect(otpRetryAfterSec(counts, NOW)).toBe(600);
    expect(otpRetryAfterSec({ ...counts, forIp: 9 }, NOW)).toBe(0);
  });

  it('reports the longest wait when several limits apply', () => {
    const counts: OtpRequestCounts = {
      forMobile: 3,
      lastForMobileAt: ago(10),
      oldestForMobileAt: ago(590),
      forIp: 10,
      oldestForIpAt: ago(3590),
    };
    expect(otpRetryAfterSec(counts, NOW)).toBe(50);
  });
});

describe('otpUsability', () => {
  const live = { expiresAt: new Date(NOW.getTime() + 60_000), consumedAt: null, attempts: 0 };

  it('is usable before expiry', () => {
    expect(otpUsability(live, NOW)).toBe('USABLE');
  });

  it('expires at expires_at', () => {
    expect(otpUsability({ ...live, expiresAt: NOW }, NOW)).toBe('EXPIRED');
  });

  it('is used up once consumed or after 5 wrong codes, even before expiry', () => {
    expect(otpUsability({ ...live, consumedAt: ago(1) }, NOW)).toBe('USED_UP');
    expect(otpUsability({ ...live, attempts: OTP_MAX_ATTEMPTS }, NOW)).toBe('USED_UP');
    expect(otpUsability({ ...live, attempts: OTP_MAX_ATTEMPTS - 1 }, NOW)).toBe('USABLE');
  });
});
