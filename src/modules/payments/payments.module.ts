import { Module } from '@nestjs/common';

import { FarmsModule } from '../farms';
import { SyncModule } from '../sync';
import { PaymentDocumentsController } from './controllers/payment-documents.controller';
import { PaymentsController } from './controllers/payments.controller';
import { LedgerRepository } from './repositories/ledger.repository';
import { PaymentsRepository } from './repositories/payments.repository';
import { DuesService } from './services/dues.service';
import { PaymentsService } from './services/payments.service';
import { SettlementService } from './services/settlement.service';
import { PaymentsSyncHandler } from './sync/payments.sync-handler';

/**
 * Money of buyers and to suppliers, and what it settles (B28, B29; DetailedFolderArchitecture: payments/).
 * Apart from sales and inventory because both write payments with their records.
 */
@Module({
  imports: [FarmsModule, SyncModule],
  controllers: [PaymentsController, PaymentDocumentsController],
  providers: [
    LedgerRepository,
    PaymentsRepository,
    DuesService,
    PaymentsService,
    SettlementService,
    PaymentsSyncHandler,
  ],
  exports: [DuesService, SettlementService],
})
export class PaymentsModule {}
