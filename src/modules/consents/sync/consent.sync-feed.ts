import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { CLOCK, type Clock } from '../../../shared/time/clock';
import { SyncRegistryService } from '../../sync';
import { ConsentsRepository } from '../repositories/consents.repository';
import { consentView } from '../services/consent-views';

/** What the owner shares, on the owner's phone (M-119). It is changed online only. */
@Injectable()
export class ConsentSyncFeed implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly consents: ConsentsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerFeed({
      entity: 'consent',
      capability: 'consent.manage',
      changes: async (tx, _ctx, range) => {
        const now = this.clock.now();
        return (await this.consents.changes(tx, range)).map(({ seq, consent }) => ({
          id: consent.id,
          seq,
          version: consent.version,
          row: consentView(consent, now),
        }));
      },
    });
  }
}
