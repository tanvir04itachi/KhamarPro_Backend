import { Injectable } from '@nestjs/common';
import { type Role, type TenantType } from '@khamarpro/shared';

import { type TxClient } from '../../../infrastructure/prisma';

export interface ActiveMembership {
  readonly membershipId: string;
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly role: Role;
  readonly canViewFinance: boolean;
}

export interface ActiveGrant {
  readonly grantId: string;
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly role: Role;
  readonly farmIds: readonly string[];
}

export interface FarmAccessRow {
  readonly farmId: string;
  readonly unitId: string | null;
}

/** Tenants a member can work in. SUSPENDED and DELETED tenants are closed (FR-TEN-06). */
const OPEN_TENANT_STATUSES = ['ACTIVE', 'DELETION_PENDING'];

/** Per-request checks behind the guards (B10). Runs in the caller's own RLS context. */
@Injectable()
export class AccessRepository {
  /** User active, device not revoked, and the login session still has an unrevoked refresh token. */
  async sessionIsLive(
    db: TxClient,
    p: { readonly userId: string; readonly sessionId: string; readonly deviceId: string },
    now: Date,
  ): Promise<boolean> {
    const rows = await db.$queryRaw<{ live: number }[]>`
      SELECT 1 AS live
        FROM app_user u
        JOIN device d ON d.user_id = u.id AND d.id = ${p.deviceId}::uuid AND d.revoked_at IS NULL
       WHERE u.id = ${p.userId}::uuid
         AND u.status = 'ACTIVE'
         AND EXISTS (SELECT 1 FROM refresh_token t
                      WHERE t.family_id = ${p.sessionId}::uuid AND t.user_id = u.id AND t.device_id = d.id
                        AND t.revoked_at IS NULL AND t.expires_at > ${now})`;
    return rows.length > 0;
  }

  async activeMembership(db: TxClient, userId: string, tenantId: string): Promise<ActiveMembership | null> {
    const m = await db.membership.findFirst({
      where: { userId, tenantId, status: 'ACTIVE', tenant: { status: { in: OPEN_TENANT_STATUSES } } },
      select: {
        id: true,
        tenantId: true,
        role: true,
        canViewFinance: true,
        tenant: { select: { type: true } },
      },
    });
    if (!m) return null;
    return {
      membershipId: m.id,
      tenantId: m.tenantId,
      tenantType: m.tenant.type,
      role: m.role,
      canViewFinance: m.canViewFinance,
    };
  }

  /**
   * An unrevoked, unexpired consultant access grant (FR-USR-06, SecurityAndAccessControl §4.1), read
   * through the grantee's own_grant_select policy. The newest one wins if there are several.
   */
  async activeGrant(db: TxClient, userId: string, tenantId: string, now: Date): Promise<ActiveGrant | null> {
    const g = await db.accessGrant.findFirst({
      where: {
        granteeUserId: userId,
        tenantId,
        revokedAt: null,
        expiresAt: { gt: now },
        tenant: { status: { in: OPEN_TENANT_STATUSES } },
      },
      select: { id: true, tenantId: true, role: true, farmIds: true, tenant: { select: { type: true } } },
      orderBy: { createdAt: 'desc' },
    });
    if (!g) return null;
    return {
      grantId: g.id,
      tenantId: g.tenantId,
      tenantType: g.tenant.type,
      role: g.role,
      farmIds: g.farmIds,
    };
  }

  /** Tenants the user ever had a membership in or a grant from, in id order. */
  async knownTenantIds(db: TxClient, userId: string): Promise<string[]> {
    const memberships = await db.membership.findMany({ where: { userId }, select: { tenantId: true } });
    const grants = await db.accessGrant.findMany({
      where: { granteeUserId: userId },
      select: { tenantId: true },
      distinct: ['tenantId'],
    });
    return [...new Set([...memberships, ...grants].map((r) => r.tenantId))].sort();
  }

  /** Needs app.tenant_id set to the membership's tenant (farm_access is tenant-isolated). */
  async farmAccess(db: TxClient, membershipId: string): Promise<FarmAccessRow[]> {
    return db.farmAccess.findMany({ where: { membershipId }, select: { farmId: true, unitId: true } });
  }
}
