import { type INestApplicationContext } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

/**
 * Scheduler role: CronRunner ticks that only enqueue work (B22). Until then the role only announces
 * itself. It never runs business logic itself.
 */
export function startScheduler(app: INestApplicationContext): Promise<void> {
  app
    .get(Logger, { strict: false })
    .log('scheduler role started (no cron jobs registered yet: B22)', 'Scheduler');
  return Promise.resolve();
}
