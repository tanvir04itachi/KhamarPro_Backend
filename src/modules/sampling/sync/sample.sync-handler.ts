import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { BATCH_SCOPE_PORT, type BatchScopePort, type RequestContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { onDevicesOf } from '../../batches';
import { assertParentPlace, idIn, omit, type Payload, type Saved, SyncRegistryService } from '../../sync';
import { CreateSampleDto } from '../dto/sample.dto';
import { SamplesRepository } from '../repositories/samples.repository';
import { sampleView, SamplesService } from '../services/samples.service';

/** Weight samples in the sync: only added (SyncProtocol §3). The batch figures follow as batch_kpi. */
@Injectable()
export class SampleSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly samples: SamplesService,
    private readonly repository: SamplesRepository,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'sample',
      table: 'sample',
      create: {
        capability: 'sample.record',
        returnsRow: false,
        assertParent: async (ctx, payload) =>
          assertParentPlace(ctx, 'batchId', await this.batches.placeOfBatch(ctx, idIn(payload, 'batchId'))),
        save: (ctx, id, payload) => this.save(ctx, id, payload),
      },
    });
    this.registry.registerFeed({
      entity: 'sample',
      capability: 'sample.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.repository.changes(tx, range, onDevicesOf(ctx, this.clock.now()));
        return rows.map(({ seq, sample }) => ({
          id: sample.id,
          seq,
          version: sample.version,
          row: sampleView(sample),
        }));
      },
    });
  }

  private save(ctx: RequestContext, id: string, payload: Payload): Promise<Saved> {
    const dto = validateDto(CreateSampleDto, { ...omit(payload, ['batchId']), id });
    return this.samples.create(ctx, idIn(payload, 'batchId'), dto);
  }
}
