import { type Prisma } from '@prisma/client';

import { canSeeFarm, type FarmAccess, unitLimit } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';

/** Null: no limit. `units` null: the whole farm. */
export type BatchScope =
  readonly { readonly farmId: string; readonly units: readonly string[] | null }[] | null;

/** The farms and units whose batches a member may list, limited to one farm when asked. */
export function batchScopeOf(access: FarmAccess, farmId: string | undefined): BatchScope {
  if (farmId !== undefined) {
    if (!canSeeFarm(access, farmId)) throw new DomainError('NOT_FOUND');
    const units = unitLimit(access, farmId);
    return [{ farmId, units: units && [...units] }];
  }
  if (access.all) return null;
  return [...access.farms].map(([id, units]) => ({ farmId: id, units: units === 'ALL' ? null : [...units] }));
}

export function inBatchScope(scope: BatchScope): Prisma.BatchWhereInput {
  if (!scope) return {};
  return {
    OR: scope.map((s) => ({ farmId: s.farmId, ...(s.units ? { unitId: { in: [...s.units] } } : {}) })),
  };
}
