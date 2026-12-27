import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { FINANCE_CAPABILITY } from '@khamarpro/shared';
import { type Observable, map } from 'rxjs';

import { type AuthedRequest } from '../auth/request';
import { stripFinanceFields } from '../finance/finance-field';
import { Envelope } from '../http/envelope';

/**
 * Wraps every successful JSON response as `{ data, meta?, warnings? }` (APIEndpoint §1.3) and removes
 * @FinanceField() properties unless the request holds finance.view (SecurityAndAccessControl §3.4).
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const ctx = context.switchToHttp().getRequest<AuthedRequest>().ctx;
    const seesMoney = ctx?.capabilities.has(FINANCE_CAPABILITY) ?? false;
    const clean = <T>(value: T): T => (seesMoney ? value : stripFinanceFields(value));
    return next.handle().pipe(
      map((body: unknown) => {
        if (body instanceof Envelope) {
          return new Envelope(clean(body.data as unknown), body.meta, body.warnings).toJSON();
        }
        // 204 No Content and streamed/raw responses pass through untouched.
        if (body === undefined) return body;
        return { data: clean(body) };
      }),
    );
  }
}
