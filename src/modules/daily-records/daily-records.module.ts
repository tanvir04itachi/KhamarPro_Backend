import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { BatchDailyRecordsController } from './controllers/batch-daily-records.controller';
import { DailyRecordsController } from './controllers/daily-records.controller';
import { LateEntriesController } from './controllers/late-entries.controller';
import { DailyRecordsRepository } from './repositories/daily-records.repository';
import { LateApprovalsRepository } from './repositories/late-approvals.repository';
import { DailyRecordsService } from './services/daily-records.service';
import { DayService } from './services/day.service';
import { LateApprovalsService } from './services/late-approvals.service';
import { PrefillService } from './services/prefill.service';

/** Daily entry, the merged day, edits and late approvals (B15; DetailedFolderArchitecture: daily-records/). */
@Module({
  imports: [BatchesModule, CatalogModule],
  controllers: [BatchDailyRecordsController, DailyRecordsController, LateEntriesController],
  providers: [
    DailyRecordsRepository,
    LateApprovalsRepository,
    DailyRecordsService,
    DayService,
    LateApprovalsService,
    PrefillService,
  ],
})
export class DailyRecordsModule {}
