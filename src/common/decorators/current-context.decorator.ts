import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import { type AuthedRequest } from '../auth/request';
import { type RequestContext } from '../context/request-context';

/** Injects the RequestContext built by the guards. Only for routes that are not @Public(). */
export const Ctx = createParamDecorator((_data: unknown, host: ExecutionContext): RequestContext => {
  const ctx = host.switchToHttp().getRequest<AuthedRequest>().ctx;
  if (!ctx) throw new Error('No request context: @Ctx() used on a public route');
  return ctx;
});
