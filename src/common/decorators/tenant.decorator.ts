import { SetMetadata } from '@nestjs/common';

export const REQUIRES_TENANT = 'khamarpro:requiresTenant';

/** The route works on the active tenant: X-Tenant-Id is required (400 without it). */
export const RequireTenant = (): MethodDecorator & ClassDecorator => SetMetadata(REQUIRES_TENANT, true);
