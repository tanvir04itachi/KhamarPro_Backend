import { applyDecorators, SetMetadata } from '@nestjs/common';

import { REQUIRES_TENANT } from './tenant.decorator';

export const FARM_SCOPE_KEY = 'khamarpro:farmScope';

/**
 * Which route parameter names the farm the request touches. Units and batches resolve to their farm
 * once those tables exist (B12, B13); until then only `kind: 'farm'` is known.
 */
export interface FarmScopeOptions {
  readonly param: string;
  readonly kind: 'farm';
}

/** Only farms assigned to the member (FR-USR-02); any other farm is 404 NOT_FOUND (§3.5). */
export const FarmScope = (options: FarmScopeOptions): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(FARM_SCOPE_KEY, options), SetMetadata(REQUIRES_TENANT, true));
