import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { DealerModule } from '../dealer';
import { FarmsModule } from '../farms';
import { HealthRecordsModule } from '../health';
import { PaymentsModule } from '../payments';
import { SyncModule } from '../sync';
import { BatchSalesController } from './controllers/batch-sales.controller';
import { BuyersController } from './controllers/buyers.controller';
import { SaleDocumentsController } from './controllers/sale-documents.controller';
import { SalesController } from './controllers/sales.controller';
import { BuyersRepository } from './repositories/buyers.repository';
import { SalesRepository } from './repositories/sales.repository';
import { BuyerLedgerService } from './services/buyer-ledger.service';
import { BuyersService } from './services/buyers.service';
import { SalesService } from './services/sales.service';
import { WithdrawalAlertService } from './services/withdrawal-alert.service';
import { SalesSyncHandler } from './sync/sales.sync-handler';

/** Buyers and their ledger, sales with their withdrawal check (B28; DetailedFolderArchitecture: sales/). */
@Module({
  imports: [BatchesModule, DealerModule, FarmsModule, HealthRecordsModule, PaymentsModule, SyncModule],
  controllers: [BatchSalesController, BuyersController, SalesController, SaleDocumentsController],
  providers: [
    BuyersRepository,
    SalesRepository,
    BuyerLedgerService,
    BuyersService,
    SalesService,
    WithdrawalAlertService,
    SalesSyncHandler,
  ],
})
export class SalesModule {}
