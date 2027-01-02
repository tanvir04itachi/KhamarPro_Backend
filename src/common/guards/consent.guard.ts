import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { DomainError } from '../../shared/errors/domain-error';
import { CONSENT_PORT, type ConsentPort } from '../auth/consent.port';
import { type AuthedRequest } from '../auth/request';
import { CONSENT_KEY, type ConsentRule } from '../decorators/consent.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @RequiresScope(...): the farm tenant in the route must share that scope with the caller's tenant. Checked on
 * every request and never cached, so a withdrawn consent counts at once (NFR-SEC-10). The consented_* views
 * check it again in the database.
 */
@Injectable()
export class ConsentGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CONSENT_PORT) private readonly consents: ConsentPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const rule = this.reflector.getAllAndOverride<ConsentRule | undefined>(CONSENT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rule) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const ctx = req.ctx;
    if (!ctx) throw new DomainError('UNAUTHENTICATED');
    const id = (param: string): string => {
      const value = req.params[param];
      if (typeof value !== 'string' || !UUID.test(value)) throw new DomainError('NOT_FOUND');
      return value.toLowerCase();
    };
    const consent = await this.consents.require(ctx, {
      grantorTenantId: id(rule.tenantParam),
      scope: rule.scope,
      ...(rule.farmParam ? { farmId: id(rule.farmParam) } : {}),
    });
    req.ctx = { ...ctx, consent };
    return true;
  }
}
