/** Request context, guards and decorators for feature modules (B10). */
export { AUTH_PORT, type AuthPort, type TenantAccess } from './auth.port';
export { BATCH_SCOPE_PORT, type BatchPlace, type BatchScopePort } from './batch-scope.port';
export { FARM_SCOPE_PORT, type FarmScopePort } from './farm-scope.port';
export { CONSENT_PORT, type ConsentNeed, type ConsentPort } from './consent.port';
export { assertCanSeePlace } from './assert-place';
export { type AuthedRequest } from './request';
export {
  type Principal,
  type TenantMember,
  type FarmAccess,
  type ConsentAccess,
  type RequestContext,
  NO_FARMS,
  memberContext,
  canSeeFarm,
  canSeeUnit,
  unitLimit,
  toDbContext,
} from '../context/request-context';
export { RequestContextStorage } from '../context/context.storage';
export { Public } from '../decorators/public.decorator';
export { Capability } from '../decorators/capability.decorator';
export { RequireTenant } from '../decorators/tenant.decorator';
export { FarmScope, type FarmScopeOptions } from '../decorators/farm-scope.decorator';
export { RequiresScope, type ConsentOptions } from '../decorators/consent.decorator';
export { Ctx } from '../decorators/current-context.decorator';
export { FinanceField, stripFinanceFields } from '../finance/finance-field';
export { JwtAuthGuard } from '../guards/jwt-auth.guard';
export { TenantContextGuard } from '../guards/tenant-context.guard';
export { RolesGuard } from '../guards/roles.guard';
export { FarmScopeGuard } from '../guards/farm-scope.guard';
export { ConsentGuard } from '../guards/consent.guard';
export { TenantContextInterceptor } from '../interceptors/tenant-context.interceptor';
