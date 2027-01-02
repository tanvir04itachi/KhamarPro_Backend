import { Module } from '@nestjs/common';

import { BATCH_SCOPE_PORT } from '../../common/auth';
import { CatalogModule } from '../catalog';
import { DealerModule } from '../dealer';
import { FarmsModule } from '../farms';
import { SuppliersModule } from '../suppliers';
import { SyncModule } from '../sync';
import { BatchesController } from './controllers/batches.controller';
import { KpiRefreshProcessor } from './processors/kpi-refresh.processor';
import { BatchKpiRepository } from './repositories/batch-kpi.repository';
import { BatchesRepository } from './repositories/batches.repository';
import { BatchClosingService } from './services/batch-closing.service';
import { BatchDirectoryService } from './services/batch-directory.service';
import { BatchKpiService } from './services/batch-kpi.service';
import { BatchLedgerService } from './services/batch-ledger.service';
import { BatchLifecycleService } from './services/batch-lifecycle.service';
import { BatchesService } from './services/batches.service';
import { BatchSyncHandler } from './sync/batch.sync-handler';

/** Batches from placement to closing (B14; DetailedFolderArchitecture: batches/). */
@Module({
  imports: [CatalogModule, DealerModule, FarmsModule, SuppliersModule, SyncModule],
  controllers: [BatchesController],
  providers: [
    BatchesRepository,
    BatchKpiRepository,
    BatchesService,
    BatchKpiService,
    BatchClosingService,
    BatchDirectoryService,
    BatchLedgerService,
    BatchLifecycleService,
    BatchSyncHandler,
    KpiRefreshProcessor,
    { provide: BATCH_SCOPE_PORT, useExisting: BatchDirectoryService },
  ],
  exports: [BATCH_SCOPE_PORT, BatchLedgerService, BatchLifecycleService],
})
export class BatchesModule {}
