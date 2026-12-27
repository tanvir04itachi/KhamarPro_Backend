import { applyDecorators, SetMetadata } from '@nestjs/common';
import { type Capability as CapabilityName } from '@khamarpro/shared';

import { REQUIRES_TENANT } from './tenant.decorator';

export const CAPABILITIES_KEY = 'khamarpro:capabilities';

/**
 * `@Capability('batch.close')`: the route needs every listed capability in the active tenant
 * (SecurityAndAccessControl §3.1); otherwise 403 FORBIDDEN_ROLE. Implies X-Tenant-Id.
 */
export const Capability = (...capabilities: CapabilityName[]): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(CAPABILITIES_KEY, capabilities), SetMetadata(REQUIRES_TENANT, true));
