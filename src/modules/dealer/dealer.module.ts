import { Module } from '@nestjs/common';

import { ConsentsModule } from '../consents';
import { IdentityModule } from '../identity';
import { SyncModule } from '../sync';
import { TenancyModule } from '../tenancy';
import { DealerLedgerController } from './controllers/dealer-ledger.controller';
import { DealerLinksController } from './controllers/dealer-links.controller';
import { DealerProfileController } from './controllers/dealer-profile.controller';
import { DealerInvitesProcessor } from './processors/dealer-invites.processor';
import { DealerLedgerRepository } from './repositories/dealer-ledger.repository';
import { DealerLinksRepository } from './repositories/dealer-links.repository';
import { DealerProfileRepository } from './repositories/dealer-profile.repository';
import { SharedFarmRepository } from './repositories/shared-farm.repository';
import { BuybackService } from './services/buyback.service';
import { DealerLedgerService } from './services/dealer-ledger.service';
import { DealerLinksService } from './services/dealer-links.service';
import { DealerProfileService } from './services/dealer-profile.service';
import { DisputesService } from './services/disputes.service';
import { DealerSyncHandler } from './sync/dealer.sync-handler';

/** The dealer workspace: shop, farmers, accounts (B33; DetailedFolderArchitecture: dealer/). */
@Module({
  imports: [ConsentsModule, IdentityModule, SyncModule, TenancyModule],
  controllers: [DealerProfileController, DealerLinksController, DealerLedgerController],
  providers: [
    DealerProfileRepository,
    DealerLinksRepository,
    DealerLedgerRepository,
    SharedFarmRepository,
    DealerProfileService,
    DealerLinksService,
    DealerLedgerService,
    BuybackService,
    DisputesService,
    DealerInvitesProcessor,
    DealerSyncHandler,
  ],
  exports: [DealerLinksService, DealerLedgerService, BuybackService, DisputesService],
})
export class DealerModule {}
