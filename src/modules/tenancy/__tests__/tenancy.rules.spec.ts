import { NO_FARMS } from '../../../common/auth';
import { farmScopeView } from '../domain/farm-access.view';
import { GRANT_MAX_DAYS, grantExpiryIssue, grantStatus } from '../domain/grant.rules';
import {
  INVITABLE_ROLES,
  invitationExpiry,
  invitationLink,
  invitationSms,
  invitationState,
} from '../domain/invitation.rules';

const NOW = new Date('2026-12-27T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;

describe('invitation rules (FR-USR-03)', () => {
  it('never invites an owner or a platform role (SecurityAndAccessControl §2.6)', () => {
    for (const role of ['OWNER', 'SUPER_ADMIN', 'EXPERT_REVIEWER', 'SUPPORT_AGENT']) {
      expect(INVITABLE_ROLES).not.toContain(role);
    }
    expect(INVITABLE_ROLES).toContain('WORKER');
  });

  it('expires after 7 days and is used once', () => {
    const expiresAt = invitationExpiry(NOW);
    expect(expiresAt.toISOString()).toBe('2027-01-03T10:00:00.000Z');
    expect(invitationState({ acceptedAt: null, expiresAt }, NOW)).toBe('PENDING');
    expect(invitationState({ acceptedAt: null, expiresAt }, expiresAt)).toBe('EXPIRED');
    expect(invitationState({ acceptedAt: NOW, expiresAt }, NOW)).toBe('ACCEPTED');
  });

  it('links to the web accept page and carries Bangla and English', () => {
    const link = invitationLink('http://localhost:3001/', 'inv_abc');
    expect(link).toBe('http://localhost:3001/invite/inv_abc');
    const text = invitationSms('মদিনা খামার', link);
    expect(text).toContain('আমন্ত্রণ');
    expect(text).toContain('KhamarPro: মদিনা খামার invited you.');
    expect(text.split(link)).toHaveLength(3);
    expect(invitationSms('x'.repeat(60), link)).toContain(`${'x'.repeat(39)}…`);
  });
});

describe('access grant rules (FR-USR-06, W-13)', () => {
  it('shows active, expiring soon, expired and revoked', () => {
    const at = (h: number): Date => new Date(NOW.getTime() + h * HOUR);
    expect(grantStatus({ expiresAt: at(48), revokedAt: null }, NOW)).toBe('ACTIVE');
    expect(grantStatus({ expiresAt: at(24), revokedAt: null }, NOW)).toBe('EXPIRING_SOON');
    expect(grantStatus({ expiresAt: NOW, revokedAt: null }, NOW)).toBe('EXPIRED');
    expect(grantStatus({ expiresAt: at(48), revokedAt: NOW }, NOW)).toBe('REVOKED');
  });

  it('needs an expiry in the future and at most 90 days ahead', () => {
    expect(grantExpiryIssue(NOW, NOW)).toBe('notInFuture');
    expect(grantExpiryIssue(new Date(NOW.getTime() + GRANT_MAX_DAYS * 24 * HOUR), NOW)).toBeNull();
    expect(grantExpiryIssue(new Date(NOW.getTime() + GRANT_MAX_DAYS * 24 * HOUR + 1), NOW)).toBe('tooLong');
  });
});

describe('farmScopeView', () => {
  it('is null for every farm and sorted farms otherwise', () => {
    expect(farmScopeView({ all: true })).toBeNull();
    expect(farmScopeView(NO_FARMS)).toEqual([]);
    const farms = new Map<string, 'ALL' | Set<string>>([
      ['b', 'ALL'],
      ['a', new Set(['u2', 'u1'])],
    ]);
    expect(farmScopeView({ all: false, farms })).toEqual([
      { farmId: 'a', unitIds: ['u1', 'u2'] },
      { farmId: 'b', unitIds: null },
    ]);
  });
});
