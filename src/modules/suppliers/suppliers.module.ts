import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments';
import { SyncModule } from '../sync';
import { SuppliersController } from './controllers/suppliers.controller';
import { SuppliersRepository } from './repositories/suppliers.repository';
import { SupplierDirectoryService } from './services/supplier-directory.service';
import { SupplierLedgerService } from './services/supplier-ledger.service';
import { SuppliersService } from './services/suppliers.service';
import { SupplierSyncHandler } from './sync/supplier.sync-handler';

/** Suppliers and their ledger, apart from finance because batches and purchases name them (B20, B29). */
@Module({
  imports: [PaymentsModule, SyncModule],
  controllers: [SuppliersController],
  providers: [
    SuppliersRepository,
    SuppliersService,
    SupplierDirectoryService,
    SupplierLedgerService,
    SupplierSyncHandler,
  ],
  exports: [SupplierDirectoryService],
})
export class SuppliersModule {}
