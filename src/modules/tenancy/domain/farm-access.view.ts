import { type FarmAccess } from '../../../common/auth';

/** A farm the member may work on; unitIds null = the whole farm. */
export interface FarmScopeView {
  readonly farmId: string;
  readonly unitIds: readonly string[] | null;
}

/** null = every farm (OWNER); otherwise the farms and units of farm_access or the grant. */
export function farmScopeView(access: FarmAccess): FarmScopeView[] | null {
  if (access.all) return null;
  return [...access.farms.entries()]
    .map(([farmId, units]) => ({ farmId, unitIds: units === 'ALL' ? null : [...units].sort() }))
    .sort((a, b) => a.farmId.localeCompare(b.farmId));
}
