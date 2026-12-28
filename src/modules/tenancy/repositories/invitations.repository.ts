import { Injectable } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

export interface InvitationRow {
  readonly id: string;
  readonly tenantId: string;
  readonly mobile: string;
  readonly role: Role;
  readonly farmIds: readonly string[];
  readonly unitIds: readonly string[];
  readonly canViewFinance: boolean;
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly createdBy: string | null;
  readonly createdAt: Date;
}

export interface NewInvitation {
  readonly id: string;
  readonly tenantId: string;
  readonly mobile: string;
  readonly role: Role;
  readonly farmIds: readonly string[];
  readonly unitIds: readonly string[];
  readonly canViewFinance: boolean;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly createdBy: string;
  readonly createdAt: Date;
}

const INVITATION_SELECT = {
  id: true,
  tenantId: true,
  mobile: true,
  role: true,
  farmIds: true,
  unitIds: true,
  canViewFinance: true,
  expiresAt: true,
  acceptedAt: true,
  createdBy: true,
  createdAt: true,
} as const;

/** invitation access (FR-USR-03). */
@Injectable()
export class InvitationsRepository {
  /** Serialises invitation writes of one tenant (daily limit, one pending invitation per number). */
  async lockTenant(db: TxClient, tenantId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invitation:${tenantId}`}))`;
  }

  async countSince(db: TxClient, tenantId: string, since: Date): Promise<number> {
    return db.invitation.count({ where: { tenantId, createdAt: { gt: since } } });
  }

  async pendingFor(db: TxClient, tenantId: string, mobile: string, now: Date): Promise<InvitationRow | null> {
    return db.invitation.findFirst({
      where: { tenantId, mobile, acceptedAt: null, expiresAt: { gt: now } },
      select: INVITATION_SELECT,
    });
  }

  /** Pending invitations of the current tenant, oldest first (GET /users). */
  async pending(db: TxClient, tenantId: string, now: Date): Promise<InvitationRow[]> {
    return db.invitation.findMany({
      where: { tenantId, acceptedAt: null, expiresAt: { gt: now } },
      select: INVITATION_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async create(db: TxClient, inv: NewInvitation): Promise<InvitationRow> {
    return db.invitation.create({
      data: { ...inv, farmIds: [...inv.farmIds], unitIds: [...inv.unitIds] },
      select: INVITATION_SELECT,
    });
  }

  /** The invitation behind a token, locked against a second accept. Auth service context. */
  async getByTokenForUpdate(db: TxClient, tokenHash: string): Promise<InvitationRow | null> {
    const rows = await db.$queryRaw<
      {
        id: string;
        tenant_id: string;
        mobile: string;
        role: Role;
        farm_ids: string[];
        unit_ids: string[];
        can_view_finance: boolean;
        expires_at: Date;
        accepted_at: Date | null;
        created_by: string | null;
        created_at: Date;
      }[]
    >(Prisma.sql`
      SELECT id::text, tenant_id::text, mobile, role, farm_ids::text[] AS farm_ids,
             unit_ids::text[] AS unit_ids, can_view_finance, expires_at, accepted_at,
             created_by::text, created_at
        FROM invitation WHERE token_hash = ${tokenHash}
         FOR UPDATE`);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          tenantId: r.tenant_id,
          mobile: r.mobile,
          role: r.role,
          farmIds: r.farm_ids,
          unitIds: r.unit_ids,
          canViewFinance: r.can_view_finance,
          expiresAt: r.expires_at,
          acceptedAt: r.accepted_at,
          createdBy: r.created_by,
          createdAt: r.created_at,
        }
      : null;
  }

  async markAccepted(db: TxClient, id: string, at: Date): Promise<void> {
    await db.invitation.update({ where: { id }, data: { acceptedAt: at } });
  }
}
