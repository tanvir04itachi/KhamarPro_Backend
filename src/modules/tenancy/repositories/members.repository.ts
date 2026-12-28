import { Injectable } from '@nestjs/common';
import { type Prisma, type Role, type TenantType } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

/** Tenants a member can work in. SUSPENDED and DELETED tenants are closed (FR-TEN-06). */
export const OPEN_TENANT_STATUSES = ['ACTIVE', 'DELETION_PENDING'];

export interface ProfileRow {
  readonly id: string;
  readonly mobile: string;
  readonly name: string | null;
  readonly language: string;
  readonly prefs: Prisma.JsonValue;
}

export interface FarmAccessRow {
  readonly farmId: string;
  readonly unitId: string | null;
}

export interface MemberRow {
  readonly membershipId: string;
  readonly userId: string;
  readonly name: string | null;
  readonly mobile: string;
  readonly role: Role;
  readonly canViewFinance: boolean;
  readonly status: string;
  readonly joinedAt: Date;
  readonly farmAccess: readonly FarmAccessRow[];
}

export interface MyMembershipRow {
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly tenantName: string;
  readonly tenantStatus: string;
  readonly role: Role;
  readonly canViewFinance: boolean;
  readonly farmAccess: readonly FarmAccessRow[];
}

const MEMBER_SELECT = {
  id: true,
  userId: true,
  role: true,
  canViewFinance: true,
  status: true,
  joinedAt: true,
  user: { select: { name: true, mobile: true } },
  farmAccess: { select: { farmId: true, unitId: true } },
} as const;

type MemberRecord = Prisma.MembershipGetPayload<{ select: typeof MEMBER_SELECT }>;

const toMember = (m: MemberRecord): MemberRow => ({
  membershipId: m.id,
  userId: m.userId,
  name: m.user.name,
  mobile: m.user.mobile,
  role: m.role,
  canViewFinance: m.canViewFinance,
  status: m.status,
  joinedAt: m.joinedAt,
  farmAccess: m.farmAccess,
});

/** app_user (own profile), membership and farm_access (B11). Runs in the caller's RLS context. */
@Injectable()
export class MembersRepository {
  /** The caller's own row (self_select). */
  async profile(db: TxClient, userId: string): Promise<ProfileRow | null> {
    return db.appUser.findUnique({
      where: { id: userId },
      select: { id: true, mobile: true, name: true, language: true, prefs: true },
    });
  }

  /** The caller's own row (self_update). */
  async updateProfile(
    db: TxClient,
    userId: string,
    data: { name?: string; language?: string; prefs: Record<string, Prisma.JsonValue> },
  ): Promise<ProfileRow> {
    return db.appUser.update({
      where: { id: userId },
      data,
      select: { id: true, mobile: true, name: true, language: true, prefs: true },
    });
  }

  /** The caller's active memberships in open tenants, with farm access (own_* policies). */
  async myMemberships(db: TxClient, userId: string): Promise<MyMembershipRow[]> {
    const rows = await db.membership.findMany({
      where: { userId, status: 'ACTIVE', tenant: { status: { in: OPEN_TENANT_STATUSES } } },
      select: {
        role: true,
        canViewFinance: true,
        tenant: { select: { id: true, type: true, name: true, status: true } },
        farmAccess: { select: { farmId: true, unitId: true } },
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((m) => ({
      tenantId: m.tenant.id,
      tenantType: m.tenant.type,
      tenantName: m.tenant.name,
      tenantStatus: m.tenant.status,
      role: m.role,
      canViewFinance: m.canViewFinance,
      farmAccess: m.farmAccess,
    }));
  }

  /** Every member of the current tenant (tenant_isolation, tenant_member_select). */
  async members(db: TxClient, tenantId: string): Promise<MemberRow[]> {
    const rows = await db.membership.findMany({
      where: { tenantId },
      select: MEMBER_SELECT,
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toMember);
  }

  async member(db: TxClient, tenantId: string, userId: string): Promise<MemberRow | null> {
    const m = await db.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      select: MEMBER_SELECT,
    });
    return m ? toMember(m) : null;
  }

  /** The member of the current tenant with this mobile, if any. */
  async memberByMobile(db: TxClient, tenantId: string, mobile: string): Promise<MemberRow | null> {
    const m = await db.membership.findFirst({ where: { tenantId, user: { mobile } }, select: MEMBER_SELECT });
    return m ? toMember(m) : null;
  }

  async setStatus(db: TxClient, membershipId: string, status: 'ACTIVE' | 'DEACTIVATED'): Promise<void> {
    await db.membership.update({ where: { id: membershipId }, data: { status } });
  }

  /**
   * Creates the membership, or brings back a deactivated one with the invited role, and replaces its
   * farm access (invitation acceptance). Needs app.tenant_id = tenantId.
   */
  async join(
    db: TxClient,
    input: {
      readonly membershipId: string;
      readonly tenantId: string;
      readonly userId: string;
      readonly role: Role;
      readonly canViewFinance: boolean;
      readonly invitedBy: string | null;
      readonly farms: readonly FarmAccessRow[];
      readonly joinedAt: Date;
      readonly newId: () => string;
    },
  ): Promise<void> {
    const m = await db.membership.upsert({
      where: { tenantId_userId: { tenantId: input.tenantId, userId: input.userId } },
      create: {
        id: input.membershipId,
        tenantId: input.tenantId,
        userId: input.userId,
        role: input.role,
        canViewFinance: input.canViewFinance,
        invitedBy: input.invitedBy,
        joinedAt: input.joinedAt,
      },
      update: {
        role: input.role,
        canViewFinance: input.canViewFinance,
        status: 'ACTIVE',
        invitedBy: input.invitedBy,
        joinedAt: input.joinedAt,
      },
      select: { id: true },
    });
    await db.farmAccess.deleteMany({ where: { tenantId: input.tenantId, membershipId: m.id } });
    if (input.farms.length > 0) {
      await db.farmAccess.createMany({
        data: input.farms.map(({ farmId, unitId }) => ({
          id: input.newId(),
          tenantId: input.tenantId,
          membershipId: m.id,
          farmId,
          unitId,
        })),
      });
    }
  }

  /** The current tenant's own row (tenant_self_select). */
  async tenant(
    db: TxClient,
    tenantId: string,
  ): Promise<{ id: string; type: TenantType; name: string; status: string } | null> {
    return db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, type: true, name: true, status: true },
    });
  }
}
