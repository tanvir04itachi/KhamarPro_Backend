import { Module } from '@nestjs/common';

import { AlertThresholdsModule } from '../alert-thresholds';
import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { PaymentsModule } from '../payments';
import { SuppliersModule } from '../suppliers';
import { SyncModule } from '../sync';
import { InventoryController } from './controllers/inventory.controller';
import { AdjustmentsRepository } from './repositories/adjustments.repository';
import { ItemsRepository } from './repositories/items.repository';
import { PurchasesRepository } from './repositories/purchases.repository';
import { StockRepository } from './repositories/stock.repository';
import { AdjustmentsService } from './services/adjustments.service';
import { FeedStockService } from './services/feed-stock.service';
import { ItemsService } from './services/items.service';
import { MedicineStockService } from './services/medicine-stock.service';
import { PurchasesService } from './services/purchases.service';
import { StockAccountsService } from './services/stock-accounts.service';
import { StockService } from './services/stock.service';
import { InventorySyncHandler } from './sync/inventory.sync-handler';

/** Items, purchases and stock (B20), consumption, costing and adjustments (B21; DetailedFolderArchitecture: inventory/). */
@Module({
  imports: [
    AlertThresholdsModule,
    BatchesModule,
    CatalogModule,
    FarmsModule,
    PaymentsModule,
    SuppliersModule,
    SyncModule,
  ],
  controllers: [InventoryController],
  providers: [
    AdjustmentsRepository,
    ItemsRepository,
    PurchasesRepository,
    StockRepository,
    AdjustmentsService,
    FeedStockService,
    ItemsService,
    MedicineStockService,
    PurchasesService,
    StockAccountsService,
    StockService,
    InventorySyncHandler,
  ],
  exports: [FeedStockService, MedicineStockService, StockService],
})
export class InventoryModule {}
