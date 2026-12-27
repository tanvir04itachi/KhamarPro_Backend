import { randomInt } from 'node:crypto';

/**
 * Owner-issued recovery codes (FR-USR-08, SecurityAndAccessControl §2.4): 8 characters, valid for
 * 10 minutes, single use. The alphabet leaves out 0/O, 1/I/L so a code can be read out over the phone.
 */
export const RECOVERY_CODE_LENGTH = 8;
export const RECOVERY_CODE_TTL_SEC = 10 * 60;
export const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Redemptions per IP per 15 minutes (APIEndpoint §35). */
export const RECOVERY_IP_LIMIT = 10;
export const RECOVERY_IP_WINDOW_SEC = 15 * 60;

export function generateRecoveryCode(): string {
  let code = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1) {
    code += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)];
  }
  return code;
}

/** Accepts the code as typed: lower case, spaces and dashes ("abcd-efgh") are fine. */
export function normalizeRecoveryCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== RECOVERY_CODE_LENGTH) return null;
  for (const ch of code) if (!RECOVERY_ALPHABET.includes(ch)) return null;
  return code;
}
