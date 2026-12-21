import { type INestApplicationContext } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

/**
 * Worker role: BullMQ processors. They arrive with B22 (queues and outbox); until then the role only
 * announces itself. In the prototype it runs in the same process as the API (PROCESS_ROLES).
 */
export function startWorker(app: INestApplicationContext): Promise<void> {
  app.get(Logger).log('worker role started (no processors registered yet: B22)', 'Worker');
  return Promise.resolve();
}
