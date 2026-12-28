import { Module } from '@nestjs/common';

import { BATCH_SCOPE_PORT } from '../../common/auth';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { BatchesController } from './controllers/batches.controller';
import { BatchKpiRepository } from './repositories/batch-kpi.repository';
import { BatchesRepository } from './repositories/batches.repository';
import { BatchClosingService } from './services/batch-closing.service';
import { BatchDirectoryService } from './services/batch-directory.service';
import { BatchKpiService } from './services/batch-kpi.service';
import { BatchLedgerService } from './services/batch-ledger.service';
import { BatchesService } from './services/batches.service';

/** Batches from placement to closing (B14; DetailedFolderArchitecture: batches/). */
@Module({
  imports: [CatalogModule, FarmsModule],
  controllers: [BatchesController],
  providers: [
    BatchesRepository,
    BatchKpiRepository,
    BatchesService,
    BatchKpiService,
    BatchClosingService,
    BatchDirectoryService,
    BatchLedgerService,
    { provide: BATCH_SCOPE_PORT, useExisting: BatchDirectoryService },
  ],
  exports: [BATCH_SCOPE_PORT, BatchLedgerService],
})
export class BatchesModule {}
