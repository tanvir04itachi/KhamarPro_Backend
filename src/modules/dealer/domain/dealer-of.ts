import { type RequestContext } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';
import { tenantOf } from '../../payments';

/** The dealer tenant of a request to /dealer. */
export function dealerOf(ctx: RequestContext): string {
  if (ctx.tenantType !== 'DEALER') {
    throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'tenantType', tenantType: ctx.tenantType }]);
  }
  return tenantOf(ctx);
}
