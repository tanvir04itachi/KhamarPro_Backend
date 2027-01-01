import { assertCanSeePlace, type RequestContext } from '../../../common/auth';

/** The farms a request reads: the one it names, else all the member sees; null = every farm. */
export function farmsOf(ctx: RequestContext, farmId?: string): readonly string[] | null {
  if (farmId !== undefined) {
    assertCanSeePlace(ctx.farmAccess, { farmId, unitId: null });
    return [farmId.toLowerCase()];
  }
  return ctx.farmAccess.all ? null : [...ctx.farmAccess.farms.keys()];
}
