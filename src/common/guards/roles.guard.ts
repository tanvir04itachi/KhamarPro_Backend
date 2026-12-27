import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type Capability } from '@khamarpro/shared';

import { DomainError } from '../../shared/errors/domain-error';
import { type AuthedRequest } from '../auth/request';
import { CAPABILITIES_KEY } from '../decorators/capability.decorator';

/** @Capability(...) on a route: the active role must hold every one, else 403 FORBIDDEN_ROLE (FR-USR-02). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const required = this.reflector.getAllAndOverride<Capability[] | undefined>(CAPABILITIES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const ctx = context.switchToHttp().getRequest<AuthedRequest>().ctx;
    const missing = required.find((c) => !ctx?.capabilities.has(c));
    if (missing) throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'capability', capability: missing }]);
    return true;
  }
}
