import { FINANCE_CAPABILITY } from '@khamarpro/shared';

import { type RequestContext, stripFinanceFields } from '../../../common/auth';

/**
 * A record as it leaves the server: without money unless the member may see it in this tenant (AC-12).
 * It becomes plain data, because the response interceptor judges by the request, which has no tenant here.
 */
export function plainRow(ctx: RequestContext, row: object): object {
  const allowed = ctx.capabilities.has(FINANCE_CAPABILITY) ? row : stripFinanceFields(row);
  return JSON.parse(JSON.stringify(allowed)) as object;
}
