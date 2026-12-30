import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { SyncModule } from '../sync';
import { SamplesController } from './controllers/samples.controller';
import { SamplesRepository } from './repositories/samples.repository';
import { SamplesService } from './services/samples.service';
import { SampleSyncHandler } from './sync/sample.sync-handler';

/** Weight samples and growth curve (B19; DetailedFolderArchitecture: sampling/). */
@Module({
  imports: [BatchesModule, SyncModule],
  controllers: [SamplesController],
  providers: [SamplesRepository, SamplesService, SampleSyncHandler],
})
export class SamplingModule {}
