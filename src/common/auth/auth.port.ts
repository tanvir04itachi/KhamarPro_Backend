import { type Principal, type TenantMember } from '../context/request-context';

export interface TenantAccess {
  /** Every tenant the caller may work in now, by tenant id. */
  readonly members: readonly TenantMember[];
  /** Tenants the caller could work in before: left, deactivated, or the grant ended. */
  readonly ended: readonly string[];
}

/**
 * What the guards need from the identity module, as a port so common/ never imports a feature module.
 * IdentityModule provides it (AccessService).
 */
export interface AuthPort {
  /**
   * Verifies the access token and that its session is still live (user active, device not revoked,
   * refresh family not revoked). Throws DomainError UNAUTHENTICATED or TOKEN_EXPIRED.
   */
  authenticate(accessToken: string): Promise<Principal>;
  /** The caller's active membership in this tenant, or null when there is none. */
  membership(principal: Principal, tenantId: string): Promise<TenantMember | null>;
  /** All tenants at once, for the sync, which is not bound to X-Tenant-Id. */
  tenants(principal: Principal): Promise<TenantAccess>;
}

export const AUTH_PORT = Symbol('AUTH_PORT');
