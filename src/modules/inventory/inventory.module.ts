import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { SuppliersModule } from '../suppliers';
import { SyncModule } from '../sync';
import { InventoryController } from './controllers/inventory.controller';
import { ItemsRepository } from './repositories/items.repository';
import { PurchasesRepository } from './repositories/purchases.repository';
import { StockRepository } from './repositories/stock.repository';
import { ItemsService } from './services/items.service';
import { PurchasesService } from './services/purchases.service';
import { StockService } from './services/stock.service';
import { InventorySyncHandler } from './sync/inventory.sync-handler';

/** Items, purchases and stock (B20; DetailedFolderArchitecture: inventory/). */
@Module({
  imports: [BatchesModule, CatalogModule, FarmsModule, SuppliersModule, SyncModule],
  controllers: [InventoryController],
  providers: [
    ItemsRepository,
    PurchasesRepository,
    StockRepository,
    ItemsService,
    PurchasesService,
    StockService,
    InventorySyncHandler,
  ],
})
export class InventoryModule {}
