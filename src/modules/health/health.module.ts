import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { InventoryModule } from '../inventory';
import { MediaModule } from '../media';
import { SyncModule } from '../sync';
import { BatchHealthController } from './controllers/batch-health.controller';
import { HealthEventsController } from './controllers/health-events.controller';
import { ScheduleTasksController } from './controllers/schedule-tasks.controller';
import { HealthEventsRepository } from './repositories/health-events.repository';
import { ScheduleTasksRepository } from './repositories/schedule-tasks.repository';
import { HealthEventsService } from './services/health-events.service';
import { SchedulePlanService } from './services/schedule-plan.service';
import { ScheduleTasksService } from './services/schedule-tasks.service';
import { SymptomPhotosService } from './services/symptom-photos.service';
import { WithdrawalService } from './services/withdrawal.service';
import { HealthSyncHandler } from './sync/health.sync-handler';

/** Schedules, tasks and what was given (B23), withdrawal (B24), diseases (B25; DetailedFolderArchitecture: health/). */
@Module({
  imports: [BatchesModule, CatalogModule, InventoryModule, MediaModule, SyncModule],
  controllers: [BatchHealthController, HealthEventsController, ScheduleTasksController],
  providers: [
    HealthEventsRepository,
    ScheduleTasksRepository,
    HealthEventsService,
    SchedulePlanService,
    ScheduleTasksService,
    SymptomPhotosService,
    WithdrawalService,
    HealthSyncHandler,
  ],
  exports: [WithdrawalService],
})
export class HealthRecordsModule {}
