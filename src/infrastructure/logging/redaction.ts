/**
 * Log redaction (SecurityAndAccessControl §7): never log OTPs, codes, passwords, tokens, PINs or full
 * mobile numbers. Mobile numbers are masked as +88017*****678; everything else is replaced.
 */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-cron-secret"]',
  'req.headers["idempotency-key"]',
  'res.headers["set-cookie"]',
  '*.otp',
  '*.code',
  '*.password',
  '*.pin',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.recoveryCode',
  '*.secret',
  '*.mobile',
  '*.*.mobile',
];

/** "+8801712345678" → "+88017*****678". Anything that is not a phone number is fully hidden. */
export function maskMobile(value: unknown): string {
  if (typeof value !== 'string') return '[REDACTED]';
  const digits = value.replace(/[^\d+]/g, '');
  if (digits.length < 8) return '[REDACTED]';
  return `${digits.slice(0, 6)}${'*'.repeat(Math.max(1, digits.length - 9))}${digits.slice(-3)}`;
}

/** pino `redact.censor`: masks mobiles, hides every other redacted value. */
export function censor(value: unknown, path: readonly string[]): string {
  return path[path.length - 1] === 'mobile' ? maskMobile(value) : '[REDACTED]';
}
