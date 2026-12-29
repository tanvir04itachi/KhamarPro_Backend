import { Inject, Injectable } from '@nestjs/common';

import {
  type AuthPort,
  type FarmAccess,
  type Principal,
  type TenantAccess,
  type TenantMember,
} from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { AccessRepository, type FarmAccessRow } from '../repositories/access.repository';
import { TokenService } from './token.service';

/** Builds FarmAccess from farm_access rows: a row without unit_id opens the whole farm. */
export function toFarmAccess(role: string, rows: readonly FarmAccessRow[]): FarmAccess {
  if (role === 'OWNER') return { all: true };
  const farms = new Map<string, 'ALL' | Set<string>>();
  for (const row of rows) {
    const farmId = row.farmId.toLowerCase();
    const current = farms.get(farmId);
    if (row.unitId === null || current === 'ALL') {
      farms.set(farmId, 'ALL');
    } else {
      farms.set(farmId, (current ?? new Set<string>()).add(row.unitId.toLowerCase()));
    }
  }
  return { all: false, farms };
}

/** A grant opens whole farms; it never carries unit limits. */
export function grantFarmAccess(farmIds: readonly string[]): FarmAccess {
  return { all: false, farms: new Map(farmIds.map((id) => [id.toLowerCase(), 'ALL' as const])) };
}

/**
 * The AuthPort for the guards (SecurityAndAccessControl §2.3, §4): verifies the access token, refuses
 * a session that was ended (deactivated user, revoked device, revoked refresh family) and loads the
 * active membership with its farm access for X-Tenant-Id. Without a membership, an active consultant
 * access grant (B11) lets the grantee in with the grant's role and farms and no finance.
 */
@Injectable()
export class AccessService implements AuthPort {
  constructor(
    private readonly tokens: TokenService,
    private readonly tx: TenantPrismaService,
    private readonly access: AccessRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async authenticate(accessToken: string): Promise<Principal> {
    const principal = this.tokens.verifyAccess(accessToken);
    const live = await this.tx.run({ tenantId: null, userId: principal.userId, role: null }, (db) =>
      this.access.sessionIsLive(db, principal, this.clock.now()),
    );
    if (!live) throw new DomainError('UNAUTHENTICATED', [{ issue: 'sessionEnded' }]);
    return principal;
  }

  async tenants(principal: Principal): Promise<TenantAccess> {
    const known = await this.tx.run({ tenantId: null, userId: principal.userId, role: null }, (db) =>
      this.access.knownTenantIds(db, principal.userId),
    );
    const members: TenantMember[] = [];
    const ended: string[] = [];
    for (const tenantId of known) {
      const member = await this.membership(principal, tenantId);
      if (member) members.push(member);
      else ended.push(tenantId);
    }
    return { members, ended };
  }

  async membership(principal: Principal, tenantId: string): Promise<TenantMember | null> {
    return this.tx.run({ tenantId: null, userId: principal.userId, role: null }, async (db) => {
      const m = await this.access.activeMembership(db, principal.userId, tenantId);
      if (!m) {
        const g = await this.access.activeGrant(db, principal.userId, tenantId, this.clock.now());
        if (!g) return null;
        await db.$executeRaw`SELECT set_config('app.tenant_id', ${g.tenantId}, true),
                                    set_config('app.role', ${g.role}, true)`;
        return {
          tenantId: g.tenantId,
          tenantType: g.tenantType,
          role: g.role,
          canViewFinance: false,
          farmAccess: grantFarmAccess(g.farmIds),
        };
      }
      // Only now, with the membership proven, may this transaction read the tenant's rows.
      await db.$executeRaw`SELECT set_config('app.tenant_id', ${m.tenantId}, true),
                                  set_config('app.role', ${m.role}, true)`;
      const rows = m.role === 'OWNER' ? [] : await this.access.farmAccess(db, m.membershipId);
      return {
        tenantId: m.tenantId,
        tenantType: m.tenantType,
        role: m.role,
        canViewFinance: m.canViewFinance,
        farmAccess: toFarmAccess(m.role, rows),
      };
    });
  }
}
