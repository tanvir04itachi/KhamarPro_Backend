import { Module } from '@nestjs/common';

import { DealerModule } from '../dealer';
import { DealerAccountsController } from './controllers/dealer-accounts.controller';
import { LedgerDisputesController } from './controllers/ledger-disputes.controller';

/** The accounts with dealers as the farm sees them (B33; DetailedFolderArchitecture: dealer-accounts/). */
@Module({
  imports: [DealerModule],
  controllers: [DealerAccountsController, LedgerDisputesController],
})
export class DealerAccountsModule {}
