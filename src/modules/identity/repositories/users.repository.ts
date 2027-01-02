import { Injectable } from '@nestjs/common';
import { type Role, type TenantType } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

export interface UserRow {
  readonly id: string;
  readonly mobile: string;
  readonly name: string | null;
  readonly language: string;
  readonly status: string;
  readonly lockedUntil: Date | null;
}

export interface TenantSummary {
  readonly id: string;
  readonly type: TenantType;
  readonly name: string;
  readonly role: Role;
}

export interface NewUser {
  readonly userId: string;
  readonly mobile: string;
  readonly name: string;
  readonly language: 'bn' | 'en';
  readonly numerals: 'BN' | 'LATN';
}

export interface NewAccount {
  readonly userId: string;
  readonly mobile: string;
  readonly name: string;
  readonly language: 'bn' | 'en';
  readonly numerals: 'BN' | 'LATN';
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly tenantName: string;
  readonly dataOwnershipVersion: string;
  readonly role: Role;
  readonly membershipId: string;
}

const USER_SELECT = {
  id: true,
  mobile: true,
  name: true,
  language: true,
  status: true,
  lockedUntil: true,
} as const;

@Injectable()
export class UsersRepository {
  /** Needs the auth service context: no user id is known yet. */
  async findByMobile(db: TxClient, mobile: string): Promise<UserRow | null> {
    return db.appUser.findUnique({ where: { mobile }, select: USER_SELECT });
  }

  async findById(db: TxClient, id: string): Promise<UserRow | null> {
    return db.appUser.findUnique({ where: { id }, select: USER_SELECT });
  }

  /**
   * Counts one failed login (FR-USR-04). The fifth failure in a row locks the account and restarts the
   * count; one statement, so concurrent failures cannot skip the lock. Returns the lock, if any.
   */
  async recordFailure(db: TxClient, userId: string, max: number, lockUntil: Date): Promise<Date | null> {
    const rows = await db.$queryRaw<{ locked_until: Date | null }[]>`
      UPDATE app_user
         SET failed_login_count = CASE WHEN failed_login_count + 1 >= ${max} THEN 0
                                       ELSE failed_login_count + 1 END,
             locked_until = CASE WHEN failed_login_count + 1 >= ${max} THEN ${lockUntil}
                                 ELSE locked_until END
       WHERE id = ${userId}::uuid
       RETURNING locked_until`;
    const until = rows[0]?.locked_until ?? null;
    return until && until.getTime() === lockUntil.getTime() ? until : null;
  }

  /** A successful login clears the failure count and any expired lock. */
  async resetFailures(db: TxClient, userId: string): Promise<void> {
    await db.appUser.updateMany({
      where: { id: userId, OR: [{ failedLoginCount: { gt: 0 } }, { lockedUntil: { not: null } }] },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
  }

  /** A user without a tenant of their own (an invitee signing up, B11). Auth service context. */
  async createUser(db: TxClient, user: NewUser): Promise<UserRow> {
    return db.appUser.create({
      data: {
        id: user.userId,
        mobile: user.mobile,
        name: user.name,
        language: user.language,
        prefs: { numerals: user.numerals },
      },
      select: USER_SELECT,
    });
  }

  /** Tenants of the user's ACTIVE memberships in ACTIVE tenants; needs app.user_id = the user. */
  async activeTenants(db: TxClient, userId: string): Promise<TenantSummary[]> {
    const rows = await db.membership.findMany({
      where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
      select: { role: true, tenant: { select: { id: true, type: true, name: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map((m) => ({ id: m.tenant.id, type: m.tenant.type, name: m.tenant.name, role: m.role }));
  }

  /** In the context of the tenant. */
  async ownerMobiles(db: TxClient, tenantId: string): Promise<string[]> {
    const rows = await db.membership.findMany({
      where: { tenantId, role: 'OWNER', status: 'ACTIVE' },
      select: { user: { select: { mobile: true } } },
    });
    return rows.map((m) => m.user.mobile);
  }

  /**
   * Signup: the tenant, its founder and the founder's membership, with the accepted data-ownership
   * version (FR-TEN-01, FR-TEN-08). Runs with app.tenant_id = the new tenant and app.role = AUTH.
   */
  async createAccount(db: TxClient, account: NewAccount): Promise<UserRow> {
    await db.tenant.create({
      data: {
        id: account.tenantId,
        type: account.tenantType,
        name: account.tenantName,
        dataOwnershipVersion: account.dataOwnershipVersion,
      },
    });
    const user = await this.createUser(db, account);
    await db.membership.create({
      data: {
        id: account.membershipId,
        tenantId: account.tenantId,
        userId: account.userId,
        role: account.role,
      },
    });
    return user;
  }
}
