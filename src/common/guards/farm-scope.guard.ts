import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { DomainError } from '../../shared/errors/domain-error';
import { FARM_SCOPE_PORT, type FarmScopePort } from '../auth/farm-scope.port';
import { type AuthedRequest } from '../auth/request';
import { canSeeFarm, canSeeUnit } from '../context/request-context';
import { FARM_SCOPE_KEY, type FarmScopeOptions } from '../decorators/farm-scope.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @FarmScope({ param, kind }): the farm or unit in the route must be one the member may see
 * (FR-USR-02). An unassigned farm is answered 404 NOT_FOUND like a farm of another tenant, so ids never
 * leak (SecurityAndAccessControl §3.5). A unit that is not assigned inside a farm the member can see is
 * 403 FORBIDDEN_FARM.
 */
@Injectable()
export class FarmScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(FARM_SCOPE_PORT) private readonly scopes: FarmScopePort,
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

    const farmId = scope.kind === 'farm' ? id : await this.scopes.farmOfUnit(ctx, id);
    if (farmId === null || !canSeeFarm(ctx.farmAccess, farmId)) throw new DomainError('NOT_FOUND');
    if (scope.kind === 'unit' && !canSeeUnit(ctx.farmAccess, farmId, id)) {
      throw new DomainError('FORBIDDEN_FARM');
    }
    return true;
  }
}
