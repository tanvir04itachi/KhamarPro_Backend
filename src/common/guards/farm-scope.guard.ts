import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { DomainError } from '../../shared/errors/domain-error';
import { BATCH_SCOPE_PORT, type BatchPlace, type BatchScopePort } from '../auth/batch-scope.port';
import { FARM_SCOPE_PORT, type FarmScopePort } from '../auth/farm-scope.port';
import { type AuthedRequest } from '../auth/request';
import { canSeeFarm, canSeeUnit, type RequestContext } from '../context/request-context';
import { FARM_SCOPE_KEY, type FarmScopeOptions } from '../decorators/farm-scope.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @FarmScope({ param, kind }): the farm, unit or batch in the route must be one the member may see
 * (FR-USR-02). An unassigned farm is answered 404 NOT_FOUND like a farm of another tenant, so ids never
 * leak (SecurityAndAccessControl §3.5). A unit that is not assigned inside a farm the member can see is
 * 403 FORBIDDEN_FARM; a batch counts as its unit.
 */
@Injectable()
export class FarmScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(FARM_SCOPE_PORT) private readonly scopes: FarmScopePort,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const scope = this.reflector.getAllAndOverride<FarmScopeOptions | undefined>(FARM_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!scope) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const ctx = req.ctx;
    const id = req.params[scope.param];
    if (!ctx || typeof id !== 'string' || !UUID.test(id)) throw new DomainError('NOT_FOUND');

    const place = await this.placeOf(ctx, scope.kind, id);
    if (place === null || !canSeeFarm(ctx.farmAccess, place.farmId)) throw new DomainError('NOT_FOUND');
    if (place.unitId !== null && !canSeeUnit(ctx.farmAccess, place.farmId, place.unitId)) {
      throw new DomainError('FORBIDDEN_FARM');
    }
    return true;
  }

  private async placeOf(
    ctx: RequestContext,
    kind: FarmScopeOptions['kind'],
    id: string,
  ): Promise<BatchPlace | { readonly farmId: string; readonly unitId: null } | null> {
    if (kind === 'farm') return { farmId: id, unitId: null };
    if (kind === 'batch') return this.batches.placeOfBatch(ctx, id);
    const farmId = await this.scopes.farmOfUnit(ctx, id);
    return farmId === null ? null : { farmId, unitId: id };
  }
}
