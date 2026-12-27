import { Injectable } from '@nestjs/common';
import { type Prisma, type Role, type TenantType } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { OPEN_TENANT_STATUSES } from './members.repository';

export interface GrantRow {
  readonly id: string;
  readonly granteeUserId: string;
  readonly granteeName: string | null;
  readonly granteeMobile: string;
  readonly role: Role;
  readonly farmIds: readonly string[];
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface MyGrantRow {
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly tenantName: string;
  readonly tenantStatus: string;
  readonly role: Role;
  readonly farmIds: readonly string[];
  readonly expiresAt: Date;
}

const GRANT_SELECT = {
  id: true,
  granteeUserId: true,
  role: true,
  farmIds: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
  grantee: { select: { name: true, mobile: true } },
} as const;

type GrantRecord = Prisma.AccessGrantGetPayload<{ select: typeof GRANT_SELECT }>;

const toGrant = (g: GrantRecord): GrantRow => ({
  id: g.id,
  granteeUserId: g.granteeUserId,
  granteeName: g.grantee.name,
  granteeMobile: g.grantee.mobile,
  role: g.role,
  farmIds: g.farmIds,
  expiresAt: g.expiresAt,
  revokedAt: g.revokedAt,
  createdAt: g.createdAt,
});

/** access_grant access (FR-USR-06). */
@Injectable()
export class GrantsRepository {
  async lockGrantee(db: TxClient, tenantId: string, granteeUserId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`grant:${tenantId}:${granteeUserId}`}))`;
  }

  /** Grants of the current tenant, newest first (GET /access-grants). */
  async list(db: TxClient, tenantId: string): Promise<GrantRow[]> {
    const rows = await db.accessGrant.findMany({
      where: { tenantId },
      select: GRANT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toGrant);
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<GrantRow | null> {
    const g = await db.accessGrant.findFirst({ where: { tenantId, id }, select: GRANT_SELECT });
    return g ? toGrant(g) : null;
  }

  async hasLiveGrant(db: TxClient, tenantId: string, granteeUserId: string, now: Date): Promise<boolean> {
    const n = await db.accessGrant.count({
      where: { tenantId, granteeUserId, revokedAt: null, expiresAt: { gt: now } },
    });
    return n > 0;
  }

  async create(
    db: TxClient,
    grant: {
      readonly id: string;
      readonly tenantId: string;
      readonly granteeUserId: string;
      readonly role: Role;
      readonly farmIds: readonly string[];
      readonly expiresAt: Date;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<GrantRow> {
    const g = await db.accessGrant.create({
      data: { ...grant, farmIds: [...grant.farmIds] },
      select: GRANT_SELECT,
    });
    return toGrant(g);
  }

  async revoke(db: TxClient, id: string, at: Date): Promise<void> {
    await db.accessGrant.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
  }

  /** The caller's own live grants in open tenants (own_grant_select, tenant_grantee_select). */
  async myGrants(db: TxClient, userId: string, now: Date): Promise<MyGrantRow[]> {
    const rows = await db.accessGrant.findMany({
      where: {
        granteeUserId: userId,
        revokedAt: null,
        expiresAt: { gt: now },
        tenant: { status: { in: OPEN_TENANT_STATUSES } },
      },
      select: {
        role: true,
        farmIds: true,
        expiresAt: true,
        tenant: { select: { id: true, type: true, name: true, status: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((g) => ({
      tenantId: g.tenant.id,
      tenantType: g.tenant.type,
      tenantName: g.tenant.name,
      tenantStatus: g.tenant.status,
      role: g.role,
      farmIds: g.farmIds,
      expiresAt: g.expiresAt,
    }));
  }
}
