import { type INestApplicationContext } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

import { type AppConfig } from './config/configuration';
import { CronRunner } from './infrastructure/cron/cron-runner.service';

/**
 * Scheduler role: enqueues the scheduled jobs and does no work itself. With CRON_MODE=external only
 * POST /internal/cron/tick does.
 */
export function startScheduler(app: INestApplicationContext, config: AppConfig): void {
  if (config.env.CRON_MODE === 'in-process') app.get(CronRunner, { strict: false }).start();
  app.get(Logger).log(`scheduler role started (${config.env.CRON_MODE})`, 'Scheduler');
}
