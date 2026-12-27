import {
  isLocked,
  LOCKOUT_MAX_FAILURES,
  LOCKOUT_SEC,
  lockDetails,
  lockedUntilAfter,
} from '../domain/lockout.rules';
import {
  generateRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_ALPHABET,
  RECOVERY_CODE_LENGTH,
  RECOVERY_CODE_TTL_SEC,
} from '../domain/recovery.rules';

const NOW = new Date('2026-12-27T10:00:00.000Z');

describe('lockout rules (FR-USR-04)', () => {
  it('locks for 15 minutes after 5 failures', () => {
    expect(LOCKOUT_MAX_FAILURES).toBe(5);
    expect(LOCKOUT_SEC).toBe(900);
    expect(lockedUntilAfter(NOW).toISOString()).toBe('2026-12-27T10:15:00.000Z');
  });

  it('is locked only before the lock ends', () => {
    expect(isLocked(null, NOW)).toBe(false);
    expect(isLocked(new Date(NOW.getTime() + 1), NOW)).toBe(true);
    expect(isLocked(NOW, NOW)).toBe(false);
    expect(lockDetails(NOW)).toEqual([{ issue: 'lockedUntil', until: NOW.toISOString() }]);
  });
});

describe('recovery codes (FR-USR-08)', () => {
  it('are 8 characters from the unambiguous alphabet, valid 10 minutes', () => {
    expect(RECOVERY_CODE_TTL_SEC).toBe(600);
    for (const ch of '01OIL') expect(RECOVERY_ALPHABET).not.toContain(ch);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const code = generateRecoveryCode();
      expect(code).toHaveLength(RECOVERY_CODE_LENGTH);
      expect(normalizeRecoveryCode(code)).toBe(code);
      seen.add(code);
    }
    expect(seen.size).toBe(200);
  });

  it('accept the code as typed and refuse anything else', () => {
    expect(normalizeRecoveryCode('k7qm-3xpa')).toBe('K7QM3XPA');
    expect(normalizeRecoveryCode(' K7QM 3XPA ')).toBe('K7QM3XPA');
    expect(normalizeRecoveryCode('K7QM3XP')).toBeNull();
    expect(normalizeRecoveryCode('K7QM3XP0')).toBeNull();
    expect(normalizeRecoveryCode('K7QM3XPAB')).toBeNull();
  });
});
