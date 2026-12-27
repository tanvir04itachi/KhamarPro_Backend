import { type Request } from 'express';

import { type Principal, type RequestContext } from '../context/request-context';

/** The Express request after the guards ran. */
export interface AuthedRequest extends Request {
  principal?: Principal;
  ctx?: RequestContext;
}
