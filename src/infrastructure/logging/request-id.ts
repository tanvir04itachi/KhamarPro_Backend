import { type IncomingMessage, type ServerResponse } from 'node:http';

import { uuid7 } from '../../shared/ids/uuid7';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Request ID for logs and error bodies (APIEndpoint §1.1 X-Request-Id). A client-supplied ID is
 * echoed only when it is short and safe; otherwise a new one is made. Always sent back in the header.
 */
export function requestIdFor(req: IncomingMessage, res: ServerResponse): string {
  const header = req.headers['x-request-id'];
  const incoming = Array.isArray(header) ? header[0] : header;
  const id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : `req_${uuid7()}`;
  res.setHeader('X-Request-Id', id);
  return id;
}
