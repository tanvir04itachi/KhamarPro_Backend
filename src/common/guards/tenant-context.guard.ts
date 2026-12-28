import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { capabilitiesFor } from '@khamarpro/shared';

import { DomainError } from '../../shared/errors/domain-error';
import { AUTH_PORT, type AuthPort } from '../auth/auth.port';
import { type AuthedRequest } from '../auth/request';
import { NO_FARMS, type RequestContext } from '../context/request-context';
import { IS_PUBLIC } from '../decorators/public.decorator';
import { REQUIRES_TENANT } from '../decorators/tenant.decorator';
import { resolveLanguage } from '../i18n/language';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Builds the RequestContext (step 4 of KhamarProBackendArchitecture §5). It is a guard, not an
 * interceptor, because Nest runs every guard before any interceptor and RolesGuard needs it.
 * X-Tenant-Id must name an active membership of the caller or an active access grant to the caller
 * (SecurityAndAccessControl §4.1), else 403 FORBIDDEN_ROLE; routes that need a tenant answer 400
 * without the header.
 */
@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_PORT) private readonly auth: AuthPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const principal = req.principal;
    if (!principal) throw new DomainError('UNAUTHENTICATED');
    const lang = resolveLanguage(req.headers['accept-language']);
    const header = req.headers['x-tenant-id'];
    const tenantId = typeof header === 'string' ? header.trim() : undefined;

    if (!tenantId) {
      if (this.reflector.getAllAndOverride<boolean>(REQUIRES_TENANT, targets)) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
      }
      req.ctx = {
        ...principal,
        tenantId: null,
        tenantType: null,
        role: null,
        capabilities: new Set(),
        farmAccess: NO_FARMS,
        lang,
      };
      return true;
    }
    if (!UUID.test(tenantId)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'isUuid' }]);
    }

    const member = await this.auth.membership(principal, tenantId.toLowerCase());
    if (!member) throw new DomainError('FORBIDDEN_ROLE', [{ field: 'X-Tenant-Id', issue: 'notAMember' }]);
    const ctx: RequestContext = {
      ...principal,
      tenantId: member.tenantId,
      tenantType: member.tenantType,
      role: member.role,
      capabilities: capabilitiesFor(member.role, { canViewFinance: member.canViewFinance }),
      farmAccess: member.farmAccess,
      lang,
    };
    req.ctx = ctx;
    return true;
  }
}
