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

  /** Tenants of the user's ACTIVE memberships in ACTIVE tenants; needs app.user_id = the user. */
  async activeTenants(db: TxClient, userId: string): Promise<TenantSummary[]> {
    const rows = await db.membership.findMany({
      where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
      select: { role: true, tenant: { select: { id: true, type: true, name: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map((m) => ({ id: m.tenant.id, type: m.tenant.type, name: m.tenant.name, role: m.role }));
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
    const user = await db.appUser.create({
      data: {
        id: account.userId,
        mobile: account.mobile,
        name: account.name,
        language: account.language,
        prefs: { numerals: account.numerals },
      },
      select: USER_SELECT,
    });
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
