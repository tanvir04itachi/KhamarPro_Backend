import { type RequestContext } from '../context/request-context';

export interface BatchPlace {
  readonly farmId: string;
  readonly unitId: string;
}

/** How FarmScopeGuard finds the unit of a batch, as a port like FarmScopePort. BatchesModule provides it. */
export interface BatchScopePort {
  /** Where a batch of the caller's tenant runs; null when it does not exist. */
  placeOfBatch(ctx: RequestContext, batchId: string): Promise<BatchPlace | null>;
}

export const BATCH_SCOPE_PORT = Symbol('BATCH_SCOPE_PORT');
