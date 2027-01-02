import { type RequestContext } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';

export function tenantOf(ctx: Pick<RequestContext, 'tenantId'>): string {
  if (!ctx.tenantId) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
  }
  return ctx.tenantId;
}
