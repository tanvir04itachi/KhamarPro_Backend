import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { DomainError } from '../../shared/errors/domain-error';
import { type AuthedRequest } from '../auth/request';
import { canSeeFarm } from '../context/request-context';
import { FARM_SCOPE_KEY, type FarmScopeOptions } from '../decorators/farm-scope.decorator';

/**
 * @FarmScope({ param, kind }): the farm in the route must be one the member may see (FR-USR-02).
 * An unassigned farm is answered 404 NOT_FOUND like a farm of another tenant, so ids never leak
 * (SecurityAndAccessControl §3.5). FORBIDDEN_FARM is for a visible farm whose unit is not assigned,
 * which needs the unit table (B12).
 */
@Injectable()
export class FarmScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const scope = this.reflector.getAllAndOverride<FarmScopeOptions | undefined>(FARM_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!scope) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const farmId = req.params[scope.param];
    if (!req.ctx || typeof farmId !== 'string' || !canSeeFarm(req.ctx.farmAccess, farmId)) {
      throw new DomainError('NOT_FOUND');
    }
    return true;
  }
}
