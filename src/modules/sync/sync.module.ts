import { Module } from '@nestjs/common';

import { CatalogModule } from '../catalog';
import { IdentityModule } from '../identity';
import { SyncController } from './controllers/sync.controller';
import { SyncRepository } from './repositories/sync.repository';
import { ChangeFeedService } from './services/change-feed.service';
import { PushService } from './services/push.service';
import { SyncRegistryService } from './services/sync-registry.service';

/**
 * Offline push and pull (B18; DetailedFolderArchitecture: sync/). Modules with records import it and
 * register their entities, so it never imports them.
 */
@Module({
  imports: [CatalogModule, IdentityModule],
  controllers: [SyncController],
  providers: [SyncRepository, SyncRegistryService, PushService, ChangeFeedService],
  exports: [SyncRegistryService],
})
export class SyncModule {}
