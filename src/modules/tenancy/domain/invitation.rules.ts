import { type Role, type TenantType } from '@khamarpro/shared';

/**
 * Invitations (FR-USR-03, SecurityAndAccessControl §2.6, §10). A farm owner invites the farm roles
 * below, a dealer its staff (FR-DLR-01); nobody can be invited as OWNER or as a platform role. The link
 * in the SMS is valid for 7 days and a tenant may send at most 20 invitations a day.
 */
export const INVITABLE_ROLES = [
  'MANAGER',
  'WORKER',
  'VET',
  'ACCOUNTANT',
  'CONTRACT_OFFICER',
] as const satisfies readonly Role[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number] | 'DEALER_STAFF';

/** A farm has no dealer staff and a dealer no workers. */
export const canInvite = (type: TenantType | null, role: InvitableRole): boolean =>
  role === 'DEALER_STAFF' ? type === 'DEALER' : type === 'FARM';

export const INVITATION_TTL_DAYS = 7;
export const INVITATIONS_PER_DAY = 20;
export const INVITATION_TOKEN_PREFIX = 'inv_';

export type InvitationState = 'PENDING' | 'ACCEPTED' | 'EXPIRED';

export function invitationState(
  inv: { readonly acceptedAt: Date | null; readonly expiresAt: Date },
  now: Date,
): InvitationState {
  if (inv.acceptedAt) return 'ACCEPTED';
  return inv.expiresAt.getTime() > now.getTime() ? 'PENDING' : 'EXPIRED';
}

export function invitationExpiry(now: Date): Date {
  return new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** The accept page of the web app (W-12 /invite/[token]); the Android app opens the same link. */
export function invitationLink(webAppUrl: string, token: string): string {
  return `${webAppUrl.replace(/\/+$/, '')}/invite/${token}`;
}

/** Bangla first, English after (LocalizationGuide: SMS carry both). Tenant names are capped at 40 chars. */
export function invitationSms(tenantName: string, link: string): string {
  const name = tenantName.length > 40 ? `${tenantName.slice(0, 39)}…` : tenantName;
  return `খামারপ্রো: ${name} আপনাকে দলে যোগ দিতে আমন্ত্রণ জানিয়েছে। ${link} KhamarPro: ${name} invited you. ${link}`;
}
