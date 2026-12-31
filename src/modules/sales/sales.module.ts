import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { FarmsModule } from '../farms';
import { HealthRecordsModule } from '../health';
import { SyncModule } from '../sync';
import { BatchSalesController } from './controllers/batch-sales.controller';
import { BuyersController } from './controllers/buyers.controller';
import { PaymentsController } from './controllers/payments.controller';
import { SalesController } from './controllers/sales.controller';
import { BuyersRepository } from './repositories/buyers.repository';
import { LedgerRepository } from './repositories/ledger.repository';
import { PaymentsRepository } from './repositories/payments.repository';
import { SalesRepository } from './repositories/sales.repository';
import { BuyerLedgerService } from './services/buyer-ledger.service';
import { BuyersService } from './services/buyers.service';
import { PaymentsService } from './services/payments.service';
import { SalesService } from './services/sales.service';
import { SettlementService } from './services/settlement.service';
import { WithdrawalAlertService } from './services/withdrawal-alert.service';
import { SalesSyncHandler } from './sync/sales.sync-handler';

/** Buyers, sales with their withdrawal check, payments and ledgers (B28; DetailedFolderArchitecture: sales/). */
@Module({
  imports: [BatchesModule, FarmsModule, HealthRecordsModule, SyncModule],
  controllers: [BatchSalesController, BuyersController, PaymentsController, SalesController],
  providers: [
    BuyersRepository,
    LedgerRepository,
    PaymentsRepository,
    SalesRepository,
    BuyerLedgerService,
    BuyersService,
    PaymentsService,
    SalesService,
    SettlementService,
    WithdrawalAlertService,
    SalesSyncHandler,
  ],
})
export class SalesModule {}
