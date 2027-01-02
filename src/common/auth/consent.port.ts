import { type ConsentScope } from '@khamarpro/shared';

import { type ConsentAccess, type RequestContext } from '../context/request-context';

/** What a partner wants to read of another tenant. */
export interface ConsentNeed {
  /** The farm tenant. */
  readonly grantorTenantId: string;
  readonly scope: ConsentScope;
  /** When the request is about one farm. */
  readonly farmId?: string;
}

/**
 * How ConsentGuard finds the consent of a farm, as a port so common/ never imports a feature module.
 * ConsentsModule provides it.
 */
export interface ConsentPort {
  /**
   * The live consent of that tenant to the caller's tenant, when it covers the need. Throws CONSENT_REVOKED
   * (410) when the farm has withdrawn it, CONSENT_REQUIRED (403) when there is none for this scope or farm.
   */
  require(ctx: RequestContext, need: ConsentNeed): Promise<ConsentAccess>;
}

export const CONSENT_PORT = Symbol('CONSENT_PORT');
