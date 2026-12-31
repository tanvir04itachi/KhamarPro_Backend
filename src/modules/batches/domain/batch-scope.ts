import { type Prisma } from '@prisma/client';

import { canSeeFarm, type FarmAccess, type RequestContext, unitLimit } from '../../../common/auth';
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

/** A worker's phone does not keep batches closed longer ago (SyncProtocol §5, NFR-PRF-08). */
const KEEP_CLOSED_MS = 180 * 24 * 60 * 60 * 1000;

/** The batches whose records go to the devices of a member. */
export function onDevicesOf(ctx: RequestContext, now: Date): Prisma.BatchWhereInput {
  const inScope = inBatchScope(batchScopeOf(ctx.farmAccess, undefined));
  if (ctx.role !== 'WORKER') return inScope;
  const since = new Date(now.getTime() - KEEP_CLOSED_MS);
  return { AND: [inScope, { OR: [{ closedAt: null }, { closedAt: { gte: since } }] }] };
}

/** Prisma leaves an empty OR out of an AND, which would open every farm to a member without any. */
export const NOTHING = { id: { in: [] as string[] } };

export function inBatchScope(scope: BatchScope): Prisma.BatchWhereInput {
  if (!scope) return {};
  if (scope.length === 0) return NOTHING;
  return {
    OR: scope.map((s) => ({ farmId: s.farmId, ...(s.units ? { unitId: { in: [...s.units] } } : {}) })),
  };
}
