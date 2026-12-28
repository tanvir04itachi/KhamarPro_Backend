import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { BatchDailyRecordsController } from './controllers/batch-daily-records.controller';
import { DailyRecordsController } from './controllers/daily-records.controller';
import { LateEntriesController } from './controllers/late-entries.controller';
import { FarmPowerOutagesController, PowerOutagesController } from './controllers/power-outages.controller';
import { DailyRecordsRepository } from './repositories/daily-records.repository';
import { LateApprovalsRepository } from './repositories/late-approvals.repository';
import { PowerOutagesRepository } from './repositories/power-outages.repository';
import { DailyRecordsService } from './services/daily-records.service';
import { DayService } from './services/day.service';
import { LateApprovalsService } from './services/late-approvals.service';
import { PowerOutagesService } from './services/power-outages.service';
import { PrefillService } from './services/prefill.service';

/** Daily entry, the merged day, edits and late approvals (B15), power outages (B16; DetailedFolderArchitecture: daily-records/). */
@Module({
  imports: [BatchesModule, CatalogModule, FarmsModule],
  controllers: [
    BatchDailyRecordsController,
    DailyRecordsController,
    LateEntriesController,
    FarmPowerOutagesController,
    PowerOutagesController,
  ],
  providers: [
    DailyRecordsRepository,
    LateApprovalsRepository,
    PowerOutagesRepository,
    DailyRecordsService,
    DayService,
    LateApprovalsService,
    PowerOutagesService,
    PrefillService,
  ],
})
export class DailyRecordsModule {}
