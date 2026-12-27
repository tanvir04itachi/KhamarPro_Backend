import { AsyncLocalStorage } from 'node:async_hooks';

import { type RequestContext } from './request-context';

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * The request context for code that has no request at hand (logging, audit). Services still take
 * the context as a parameter (CodingStandards §3); this is the fallback, set by TenantContextInterceptor.
 */
export const RequestContextStorage = {
  run<T>(ctx: RequestContext, fn: () => T): T {
    return storage.run(ctx, fn);
  },
  current(): RequestContext | undefined {
    return storage.getStore();
  },
};
