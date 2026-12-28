import { DomainError } from '../../shared/errors/domain-error';
import { canSeeFarm, canSeeUnit, type FarmAccess } from '../context/request-context';

/**
 * The member may see this farm and unit (FR-USR-02). An unassigned farm is 404 NOT_FOUND like one of
 * another tenant, so ids never leak (SecurityAndAccessControl §3.5); an unassigned unit of a farm the
 * member sees is 403 FORBIDDEN_FARM. `unitId` null: the whole farm is meant.
 */
export function assertCanSeePlace(
  access: FarmAccess,
  place: { readonly farmId: string; readonly unitId: string | null } | null,
): void {
  if (place === null || !canSeeFarm(access, place.farmId)) throw new DomainError('NOT_FOUND');
  if (place.unitId !== null && !canSeeUnit(access, place.farmId, place.unitId)) {
    throw new DomainError('FORBIDDEN_FARM');
  }
}
