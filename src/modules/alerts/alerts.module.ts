import { Module } from '@nestjs/common';

import { AlertThresholdsModule } from '../alert-thresholds';
import { BatchesModule } from '../batches';
import { HealthRecordsModule } from '../health';
import { InventoryModule } from '../inventory';
import { SyncModule } from '../sync';
import { AlertsController } from './controllers/alerts.controller';
import { AlertEvalProcessor } from './processors/alert-eval.processor';
import { AlertFactsRepository } from './repositories/alert-facts.repository';
import { AlertsRepository } from './repositories/alerts.repository';
import { AlertEngineService } from './services/alert-engine.service';
import { AlertEscalationService } from './services/alert-escalation.service';
import { AlertNoticeService } from './services/alert-notice.service';
import { AlertRaiserService } from './services/alert-raiser.service';
import { AlertsService } from './services/alerts.service';
import { AlertSyncHandler } from './sync/alert.sync-handler';

/** The alert engine and the inbox (B26; DetailedFolderArchitecture: alerts/). */
@Module({
  imports: [AlertThresholdsModule, BatchesModule, HealthRecordsModule, InventoryModule, SyncModule],
  controllers: [AlertsController],
  providers: [
    AlertFactsRepository,
    AlertsRepository,
    AlertEngineService,
    AlertEscalationService,
    AlertNoticeService,
    AlertRaiserService,
    AlertsService,
    AlertEvalProcessor,
    AlertSyncHandler,
  ],
  exports: [AlertNoticeService],
})
export class AlertsModule {}
