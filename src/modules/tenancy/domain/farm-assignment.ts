import { type UnitPlace } from '../../farms';

/** One farm_access row to write; unitId null = the whole farm. */
export interface FarmAssignment {
  readonly farmId: string;
  readonly unitId: string | null;
}

/**
 * The farm_access rows of an invitation: a farm with chosen units opens only those, any other farm
 * opens whole. A deleted unit gives no row but still counts as a limit, so losing it never opens the
 * whole farm.
 */
export function farmAssignments(
  farmIds: readonly string[],
  unitIds: readonly string[],
  places: ReadonlyMap<string, UnitPlace>,
): FarmAssignment[] {
  return farmIds.flatMap((farmId): FarmAssignment[] => {
    const units = unitIds.filter((id) => places.get(id)?.farmId === farmId);
    if (units.length === 0) return [{ farmId, unitId: null }];
    return units.filter((id) => places.get(id)?.deleted === false).map((unitId) => ({ farmId, unitId }));
  });
}
