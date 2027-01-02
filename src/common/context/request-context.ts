import {
  type Capability,
  capabilitiesFor,
  type ConsentScope,
  type Language,
  type Role,
  type TenantType,
} from '@khamarpro/shared';

import { type DbContext } from '../../infrastructure/prisma';

/** Who is calling: the verified access token, checked against a live session (SecurityAndAccessControl §2.3). */
export interface Principal {
  readonly userId: string;
  /** The login session (refresh token family; the `sid` claim). */
  readonly sessionId: string;
  readonly deviceId: string;
}

/**
 * Farms the member may see. An OWNER sees every farm (DatabaseSchema §2 farm_access: "empty set for
 * OWNER = all farms"); every other role sees only the farms of its farm_access rows, each either whole
 * or limited to some units. No rows means no farms.
 */
export type FarmAccess =
  | { readonly all: true }
  | { readonly all: false; readonly farms: ReadonlyMap<string, 'ALL' | ReadonlySet<string>> };

/** The active membership behind X-Tenant-Id. */
export interface TenantMember {
  readonly tenantId: string;
  readonly tenantType: TenantType;
  readonly role: Role;
  readonly canViewFinance: boolean;
  readonly farmAccess: FarmAccess;
}

/** A live consent of a farm tenant to a partner tenant (BR-10). */
export interface ConsentAccess {
  readonly consentId: string;
  readonly grantorTenantId: string;
  readonly scopes: readonly ConsentScope[];
  /** Null: every farm of the tenant. */
  readonly farmIds: readonly string[] | null;
}

/**
 * Everything a request may do, built once per request by TenantContextGuard (KhamarProBackendArchitecture
 * §5). Without X-Tenant-Id the tenant fields are null and the request holds no capability.
 */
export interface RequestContext extends Principal {
  readonly tenantId: string | null;
  readonly tenantType: TenantType | null;
  readonly role: Role | null;
  readonly capabilities: ReadonlySet<Capability>;
  readonly farmAccess: FarmAccess;
  readonly lang: Language;
  /** Only on routes with @RequiresScope: what another tenant shares with this one. */
  readonly consent?: ConsentAccess;
}

/** What a member may do in one tenant. */
export function memberContext(principal: Principal, member: TenantMember, lang: Language): RequestContext {
  return {
    ...principal,
    tenantId: member.tenantId,
    tenantType: member.tenantType,
    role: member.role,
    capabilities: capabilitiesFor(member.role, { canViewFinance: member.canViewFinance }),
    farmAccess: member.farmAccess,
    lang,
  };
}

export const NO_FARMS: FarmAccess = { all: false, farms: new Map() };

export function canSeeFarm(access: FarmAccess, farmId: string): boolean {
  return access.all || access.farms.has(farmId.toLowerCase());
}

/** The units of a farm the member is limited to; null = no limit (the whole farm). */
export function unitLimit(access: FarmAccess, farmId: string): ReadonlySet<string> | null {
  if (access.all) return null;
  const units = access.farms.get(farmId.toLowerCase());
  if (units === 'ALL') return null;
  return units ?? new Set();
}

export function canSeeUnit(access: FarmAccess, farmId: string, unitId: string): boolean {
  return unitLimit(access, farmId)?.has(unitId.toLowerCase()) ?? true;
}

/** The RLS session settings for this request (set_config app.tenant_id / app.user_id / app.role). */
export function toDbContext(ctx: RequestContext): DbContext {
  return { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
}
