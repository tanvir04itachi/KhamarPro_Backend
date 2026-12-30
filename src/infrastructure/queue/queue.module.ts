import { Global, Module } from '@nestjs/common';

import { CRONS } from '../../jobs/crons';
import { CronController } from '../cron/cron.controller';
import { CronRunRepository } from '../cron/cron-run.repository';
import { CRON_DEFINITIONS, CronRunner } from '../cron/cron-runner.service';
import { CleanupService } from './cleanup.service';
import { JobRegistry } from './job-registry.service';
import { OutboxRepository } from './outbox.repository';
import { OutboxService } from './outbox.service';
import { DEFAULT_QUEUE_SETTINGS, QUEUE_SETTINGS, WorkerRunner } from './worker-runner.service';

/**
 * Background jobs (B22). Every role loads it; only the worker role starts WorkerRunner and with it uses
 * Redis, only the scheduler role starts the timer of CronRunner.
 */
@Global()
@Module({
  controllers: [CronController],
  providers: [
    { provide: QUEUE_SETTINGS, useValue: DEFAULT_QUEUE_SETTINGS },
    { provide: CRON_DEFINITIONS, useValue: CRONS },
    OutboxRepository,
    OutboxService,
    JobRegistry,
    WorkerRunner,
    CronRunRepository,
    CronRunner,
    CleanupService,
  ],
  exports: [OutboxService, JobRegistry, CleanupService],
})
export class QueueModule {}
