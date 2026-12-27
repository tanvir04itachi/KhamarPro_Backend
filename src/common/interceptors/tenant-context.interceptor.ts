import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';

import { type AuthedRequest } from '../auth/request';
import { RequestContextStorage } from '../context/context.storage';

/** Runs the handler with the request's RequestContext in AsyncLocalStorage (RequestContextStorage). */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ctx =
      context.getType() === 'http' ? context.switchToHttp().getRequest<AuthedRequest>().ctx : undefined;
    if (!ctx) return next.handle();
    return new Observable((subscriber) =>
      RequestContextStorage.run(ctx, () => next.handle().subscribe(subscriber)),
    );
  }
}
