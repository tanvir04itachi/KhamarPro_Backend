import { isUUID } from 'class-validator';

import { canSeeFarm, canSeeUnit, type RequestContext } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';
import { type Payload } from './sync.types';

/** An id of another record in a payload, lower case. */
export function idIn(payload: Payload, field: string): string {
  const value = payload[field];
  if (!isUUID(value, 'all')) throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'isUuid' }]);
  return (value as string).toLowerCase();
}

export function omit(payload: Payload, fields: readonly string[]): Payload {
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !fields.includes(key)));
}

/**
 * The place a new record goes to. Unlike REST, which hides an unassigned farm behind 404, the device gets
 * FORBIDDEN_FARM: it knew the farm when the record was made, and PARENT_MISSING would be sent for ever.
 */
export function assertParentPlace(
  ctx: RequestContext,
  field: string,
  place: { readonly farmId: string; readonly unitId: string | null; readonly deleted?: boolean } | null,
): void {
  if (!place) throw new DomainError('PARENT_MISSING', [{ field, issue: 'notFound' }]);
  if (place.deleted) throw new DomainError('NOT_FOUND', [{ field, issue: 'deleted' }]);
  if (
    !canSeeFarm(ctx.farmAccess, place.farmId) ||
    (place.unitId !== null && !canSeeUnit(ctx.farmAccess, place.farmId, place.unitId))
  ) {
    throw new DomainError('FORBIDDEN_FARM', [{ field, issue: 'notAssigned' }]);
  }
}
