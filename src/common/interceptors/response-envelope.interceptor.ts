import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { type Observable, map } from 'rxjs';

import { Envelope } from '../http/envelope';

/** Wraps every successful JSON response as `{ data, meta?, warnings? }` (APIEndpoint §1.3). */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    return next.handle().pipe(
      map((body: unknown) => {
        if (body instanceof Envelope) return body.toJSON();
        // 204 No Content and streamed/raw responses pass through untouched.
        if (body === undefined) return body;
        return { data: body };
      }),
    );
  }
}
