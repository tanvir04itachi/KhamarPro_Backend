import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { DomainError } from '../../shared/errors/domain-error';
import { AUTH_PORT, type AuthPort } from '../auth/auth.port';
import { type AuthedRequest } from '../auth/request';
import { IS_PUBLIC } from '../decorators/public.decorator';

const BEARER = /^Bearer\s+(\S+)$/i;

/**
 * Every route needs `Authorization: Bearer <access token>` unless it is @Public() (KhamarProBackendArchitecture
 * §5, step 3). An X-Device-Id that differs from the token's device is refused (device binding, §2.3).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_PORT) private readonly auth: AuthPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) {
      return true;
    }
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    const token = typeof header === 'string' ? BEARER.exec(header)?.[1] : undefined;
    if (!token) throw new DomainError('UNAUTHENTICATED', [{ field: 'Authorization', issue: 'required' }]);

    const principal = await this.auth.authenticate(token);
    const device = req.headers['x-device-id'];
    if (typeof device === 'string' && device.toLowerCase() !== principal.deviceId.toLowerCase()) {
      throw new DomainError('UNAUTHENTICATED', [{ field: 'X-Device-Id', issue: 'deviceMismatch' }]);
    }
    req.principal = principal;
    return true;
  }
}
