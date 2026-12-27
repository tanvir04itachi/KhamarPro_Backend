import { type Principal, type TenantMember } from '../context/request-context';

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
}

export const AUTH_PORT = Symbol('AUTH_PORT');
