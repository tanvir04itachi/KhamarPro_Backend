import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type MediaStatus } from '@prisma/client';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { MediaDirectoryService } from '../../media';
import { type HealthEventRow, HealthEventsRepository } from '../repositories/health-events.repository';

/** Photos and short videos of sick animals (FR-HLT-09, M-58). */
@Injectable()
export class SymptomPhotosService implements OnModuleInit {
  constructor(
    private readonly media: MediaDirectoryService,
    private readonly events: HealthEventsRepository,
  ) {}

  onModuleInit(): void {
    this.media.register({
      purpose: 'SYMPTOM',
      uploadCapability: 'disease.log',
      viewCapability: 'disease.view',
      placesOf: (tx, tenantId, media) => this.events.placesOfPhoto(tx, tenantId, media),
    });
  }

  assertAttachable(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    ids: readonly string[],
  ): Promise<void> {
    return this.media.assertAttachable(tx, ctx, tenantId, 'SYMPTOM', ids, 'photoMediaIds');
  }

  statuses(
    tx: TxClient,
    tenantId: string,
    events: readonly HealthEventRow[],
  ): Promise<ReadonlyMap<string, MediaStatus>> {
    return this.media.statuses(
      tx,
      tenantId,
      events.flatMap((e) => e.data.mediaIds),
    );
  }
}
