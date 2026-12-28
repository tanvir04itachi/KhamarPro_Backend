import { Inject, Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { type RequestContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { AccountsService, grantFarmAccess, toFarmAccess } from '../../identity';
import { farmScopeView } from '../domain/farm-access.view';
import {
  type DeviceResponse,
  type MeResponse,
  type MyTenantResponse,
  type PermissionsResponse,
  type UpdateMeDto,
} from '../dto/me.dto';
import { GrantsRepository } from '../repositories/grants.repository';
import { MembersRepository, type ProfileRow } from '../repositories/members.repository';

type Prefs = Record<string, Prisma.JsonValue>;

const asPrefs = (value: Prisma.JsonValue): Prefs =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? ({ ...value } as Prefs) : {};

function toMe(row: ProfileRow): MeResponse {
  const prefs = asPrefs(row.prefs);
  const quiet = prefs['quietHours'];
  const quietHours =
    quiet !== null &&
    typeof quiet === 'object' &&
    !Array.isArray(quiet) &&
    typeof quiet['start'] === 'string' &&
    typeof quiet['end'] === 'string'
      ? { start: quiet['start'], end: quiet['end'] }
      : null;
  return {
    id: row.id,
    mobile: row.mobile,
    name: row.name,
    language: row.language,
    numerals: prefs['numerals'] === 'LATN' ? 'LATN' : 'BN',
    highContrast: prefs['highContrast'] === true,
    quietHours,
  };
}

/** The signed-in user's own profile, tenants, permissions and devices (APIEndpoint §4, B11). */
@Injectable()
export class MeService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly members: MembersRepository,
    private readonly grants: GrantsRepository,
    private readonly accounts: AccountsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async profile(ctx: RequestContext): Promise<MeResponse> {
    const row = await this.db.run(this.self(ctx), (tx) => this.members.profile(tx, ctx.userId));
    if (!row) throw new DomainError('UNAUTHENTICATED');
    return toMe(row);
  }

  /** Name, language and display preferences (numerals, high contrast, quiet hours). */
  async update(ctx: RequestContext, dto: UpdateMeDto): Promise<MeResponse> {
    const row = await this.db.run(this.self(ctx), async (tx) => {
      const current = await this.members.profile(tx, ctx.userId);
      if (!current) throw new DomainError('UNAUTHENTICATED');
      const prefs = asPrefs(current.prefs);
      if (dto.numerals !== undefined) prefs['numerals'] = dto.numerals;
      if (dto.highContrast !== undefined) prefs['highContrast'] = dto.highContrast;
      if (dto.quietHours !== undefined) {
        prefs['quietHours'] = dto.quietHours
          ? { start: dto.quietHours.start, end: dto.quietHours.end }
          : null;
      }
      return this.members.updateProfile(tx, ctx.userId, {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.language !== undefined ? { language: dto.language } : {}),
        prefs,
      });
    });
    return toMe(row);
  }

  /** Every tenant the user can switch to: memberships, then live consultant grants. */
  async tenants(ctx: RequestContext): Promise<MyTenantResponse[]> {
    const now = this.clock.now();
    return this.db.run(this.self(ctx), async (tx) => {
      const memberships = await this.members.myMemberships(tx, ctx.userId);
      const grants = await this.grants.myGrants(tx, ctx.userId, now);
      const viaMembership = memberships.map((m): MyTenantResponse => ({
        id: m.tenantId,
        type: m.tenantType,
        name: m.tenantName,
        status: m.tenantStatus,
        role: m.role,
        access: 'MEMBER',
        canViewFinance: m.role === 'OWNER' || m.canViewFinance,
        farms: farmScopeView(toFarmAccess(m.role, m.farmAccess)),
        expiresAt: null,
      }));
      const memberOf = new Set(viaMembership.map((t) => t.id));
      const viaGrant = grants
        .filter((g) => !memberOf.has(g.tenantId))
        .map((g): MyTenantResponse => ({
          id: g.tenantId,
          type: g.tenantType,
          name: g.tenantName,
          status: g.tenantStatus,
          role: g.role,
          access: 'GRANT',
          canViewFinance: false,
          farms: farmScopeView(grantFarmAccess(g.farmIds)),
          expiresAt: g.expiresAt.toISOString(),
        }));
      return [...viaMembership, ...viaGrant];
    });
  }

  /** The effective capabilities for X-Tenant-Id, so the apps hide what the API refuses. */
  permissions(ctx: RequestContext): PermissionsResponse {
    if (!ctx.tenantId || !ctx.role)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return {
      tenantId: ctx.tenantId,
      role: ctx.role,
      capabilities: [...ctx.capabilities].sort(),
      farms: farmScopeView(ctx.farmAccess),
    };
  }

  async devices(ctx: RequestContext): Promise<DeviceResponse[]> {
    const rows = await this.accounts.listDevices(ctx.userId);
    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      appVersion: d.appVersion,
      lastSeenAt: d.lastSeenAt.toISOString(),
      revokedAt: d.revokedAt?.toISOString() ?? null,
      current: d.id.toLowerCase() === ctx.deviceId.toLowerCase(),
    }));
  }

  /** Signs a device out for good (lost phone). Revoking the current device ends this session too. */
  async revokeDevice(ctx: RequestContext, deviceId: string): Promise<void> {
    if (!(await this.accounts.revokeDevice(ctx.userId, deviceId))) throw new DomainError('NOT_FOUND');
  }

  /** Own rows only: no tenant, so tenant-isolated rows stay closed. */
  private self(ctx: RequestContext): { tenantId: null; userId: string; role: null } {
    return { tenantId: null, userId: ctx.userId, role: null };
  }
}
