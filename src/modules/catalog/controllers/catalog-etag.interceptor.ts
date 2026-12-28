import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { type Request, type Response } from 'express';
import { type Observable, of } from 'rxjs';

import { CatalogService } from '../services/catalog.service';

/** Raise it when a catalog response changes shape, so clients drop bodies cached under the old one. */
const FORMAT = 1;

/**
 * The catalog version is the ETag of every catalog response (APIEndpoint §7). It is read before the
 * data: a change in between only makes the client fetch again. When If-None-Match still matches, the
 * query is skipped and Express answers 304 for the empty body.
 */
@Injectable()
export class CatalogEtagInterceptor implements NestInterceptor {
  constructor(private readonly catalog: CatalogService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const { version } = await this.catalog.version();
    http.getResponse<Response>().set({
      ETag: `W/"catalog-${FORMAT}-${version}"`,
      'Cache-Control': 'private, no-cache',
    });
    return http.getRequest<Request>().fresh ? of(undefined) : next.handle();
  }
}
