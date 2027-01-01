import { Module } from '@nestjs/common';

import { AlertThresholdsModule } from '../alert-thresholds';
import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { InventoryModule } from '../inventory';
import { MediaModule } from '../media';
import { SyncModule } from '../sync';
import { BatchDailyRecordsController } from './controllers/batch-daily-records.controller';
import { DailyRecordsController } from './controllers/daily-records.controller';
import { LateEntriesController } from './controllers/late-entries.controller';
import { FarmPowerOutagesController, PowerOutagesController } from './controllers/power-outages.controller';
import { DailyRecordsRepository } from './repositories/daily-records.repository';
import { LateApprovalsRepository } from './repositories/late-approvals.repository';
import { PowerOutagesRepository } from './repositories/power-outages.repository';
import { DailyRecordsService } from './services/daily-records.service';
import { DayService } from './services/day.service';
import { EntryFeedService } from './services/entry-feed.service';
import { LateApprovalsService } from './services/late-approvals.service';
import { MortalityPhotosService } from './services/mortality-photos.service';
import { MortalityWatchService } from './services/mortality-watch.service';
import { OutageFuelService } from './services/outage-fuel.service';
import { PowerOutagesService } from './services/power-outages.service';
import { PrefillService } from './services/prefill.service';
import { DailyRecordSyncHandler } from './sync/daily-record.sync-handler';
import { PowerOutageSyncHandler } from './sync/power-outage.sync-handler';

/** Daily entry, the merged day, edits and late approvals (B15), power outages (B16; DetailedFolderArchitecture: daily-records/). */
@Module({
  imports: [
    AlertThresholdsModule,
    BatchesModule,
    CatalogModule,
    FarmsModule,
    InventoryModule,
    MediaModule,
    SyncModule,
  ],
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
    EntryFeedService,
    LateApprovalsService,
    MortalityPhotosService,
    MortalityWatchService,
    OutageFuelService,
    PowerOutagesService,
    PrefillService,
    DailyRecordSyncHandler,
    PowerOutageSyncHandler,
  ],
  exports: [OutageFuelService],
})
export class DailyRecordsModule {}
