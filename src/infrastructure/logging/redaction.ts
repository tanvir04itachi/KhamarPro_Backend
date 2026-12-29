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

/** Opaque tokens that can appear as a path segment (invitation links: /invitations/inv_…/accept). */
const TOKEN_SEGMENT = /^(?:inv|rt|st)_[A-Za-z0-9_.-]+$/;

/** The signature of a signed file URL (infrastructure/storage). */
const SIGNATURE = /([?&]sig=)[^&]*/g;

/** The request URL as logged, with token path segments and signatures replaced. */
export function redactUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  const q = url.indexOf('?');
  const path = q === -1 ? url : url.slice(0, q);
  const query = q === -1 ? '' : url.slice(q).replace(SIGNATURE, '$1[REDACTED]');
  const safe = path
    .split('/')
    .map((segment) => (TOKEN_SEGMENT.test(segment) ? '[REDACTED]' : segment))
    .join('/');
  return `${safe}${query}`;
}
