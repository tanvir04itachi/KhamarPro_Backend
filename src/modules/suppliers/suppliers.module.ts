import { Module } from '@nestjs/common';

import { SyncModule } from '../sync';
import { SuppliersController } from './controllers/suppliers.controller';
import { SuppliersRepository } from './repositories/suppliers.repository';
import { SupplierDirectoryService } from './services/supplier-directory.service';
import { SuppliersService } from './services/suppliers.service';
import { SupplierSyncHandler } from './sync/supplier.sync-handler';

/** Suppliers, apart from finance because batches and purchases name them (B20). */
@Module({
  imports: [SyncModule],
  controllers: [SuppliersController],
  providers: [SuppliersRepository, SuppliersService, SupplierDirectoryService, SupplierSyncHandler],
  exports: [SupplierDirectoryService],
})
export class SuppliersModule {}
