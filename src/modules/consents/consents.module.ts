import { Global, Module } from '@nestjs/common';

import { CONSENT_PORT } from '../../common/auth';
import { FarmsModule } from '../farms';
import { SyncModule } from '../sync';
import { ConsentRequestsController } from './controllers/consent-requests.controller';
import { ConsentsController } from './controllers/consents.controller';
import { ConsentRequestsRepository } from './repositories/consent-requests.repository';
import { ConsentsRepository } from './repositories/consents.repository';
import { ConsentAccessService } from './services/consent-access.service';
import { ConsentLifecycleService } from './services/consent-lifecycle.service';
import { ConsentRequestsService } from './services/consent-requests.service';
import { ConsentsService } from './services/consents.service';
import { ConsentSyncFeed } from './sync/consent.sync-feed';

/** What a farm shares with dealers, programmes and contract companies (B32; BR-10). Global for the guard. */
@Global()
@Module({
  imports: [FarmsModule, SyncModule],
  controllers: [ConsentRequestsController, ConsentsController],
  providers: [
    ConsentsRepository,
    ConsentRequestsRepository,
    ConsentsService,
    ConsentRequestsService,
    ConsentAccessService,
    ConsentLifecycleService,
    ConsentSyncFeed,
    { provide: CONSENT_PORT, useExisting: ConsentAccessService },
  ],
  exports: [ConsentRequestsService, ConsentAccessService, ConsentLifecycleService, CONSENT_PORT],
})
export class ConsentsModule {}
