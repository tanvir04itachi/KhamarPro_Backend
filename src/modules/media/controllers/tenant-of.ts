import { type RequestContext } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';

/** The tenant of the request; the guard has already refused one without it. */
export function tenantOf(ctx: RequestContext): string {
  if (!ctx.tenantId) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
  }
  return ctx.tenantId;
}
