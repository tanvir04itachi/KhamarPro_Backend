import { type RequestContext } from '../context/request-context';

/**
 * How FarmScopeGuard finds the farm of a unit, as a port so common/ never imports a feature module.
 * FarmsModule provides it.
 */
export interface FarmScopePort {
  /** The farm of a unit of the caller's tenant; null when it does not exist or is deleted. */
  farmOfUnit(ctx: RequestContext, unitId: string): Promise<string | null>;
}

export const FARM_SCOPE_PORT = Symbol('FARM_SCOPE_PORT');
