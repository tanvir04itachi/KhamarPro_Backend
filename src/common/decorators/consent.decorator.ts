import { applyDecorators, SetMetadata } from '@nestjs/common';
import { type ConsentScope } from '@khamarpro/shared';

import { REQUIRES_TENANT } from './tenant.decorator';

export const CONSENT_KEY = 'khamarpro:consent';

/** Which route parameters name the farm tenant, and the farm when the route is about one. */
export interface ConsentOptions {
  readonly tenantParam: string;
  readonly farmParam?: string;
}

export interface ConsentRule extends ConsentOptions {
  readonly scope: ConsentScope;
}

/**
 * `@RequiresScope('MORTALITY', { tenantParam: 'farmerId' })`: a partner reads data of another tenant, which
 * must share this scope with the partner's own tenant (BR-10, SecurityAndAccessControl §5). X-Tenant-Id names
 * the partner. The handler finds the consent in `ctx.consent`.
 */
export const RequiresScope = (
  scope: ConsentScope,
  options: ConsentOptions,
): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(CONSENT_KEY, { scope, ...options } satisfies ConsentRule),
    SetMetadata(REQUIRES_TENANT, true),
  );
