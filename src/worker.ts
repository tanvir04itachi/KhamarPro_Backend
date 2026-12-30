import { type INestApplicationContext } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

import { WorkerRunner } from './infrastructure/queue';

/**
 * Worker role: runs the background jobs (B22). Locally it is the same process as the API (PROCESS_ROLES).
 * It starts without Redis; the jobs then wait in the outbox.
 */
export function startWorker(app: INestApplicationContext): void {
  app.get(WorkerRunner, { strict: false }).start();
  app.get(Logger).log('worker role started', 'Worker');
}
