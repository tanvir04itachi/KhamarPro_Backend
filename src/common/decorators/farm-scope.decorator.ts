import { applyDecorators, SetMetadata } from '@nestjs/common';

import { REQUIRES_TENANT } from './tenant.decorator';

export const FARM_SCOPE_KEY = 'khamarpro:farmScope';

/**
 * Which route parameter names the farm or unit the request touches. Batches resolve to their unit once
 * that table exists (B14).
 */
export interface FarmScopeOptions {
  readonly param: string;
  readonly kind: 'farm' | 'unit';
}

/**
 * Only farms and units assigned to the member (FR-USR-02). Another farm is 404 NOT_FOUND; an
 * unassigned unit of a farm the member sees is 403 FORBIDDEN_FARM (SecurityAndAccessControl §3.5).
 */
export const FarmScope = (options: FarmScopeOptions): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(FARM_SCOPE_KEY, options), SetMetadata(REQUIRES_TENANT, true));
