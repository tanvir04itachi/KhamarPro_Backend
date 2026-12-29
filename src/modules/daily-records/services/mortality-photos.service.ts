import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type MediaStatus } from '@prisma/client';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { MediaDirectoryService } from '../../media';
import { type CausePhotos } from '../domain/daily-record.rules';
import { DailyRecordsRepository, type EntryRow } from '../repositories/daily-records.repository';

/** Photos of dead birds and fish on the causes of death (FR-DLY-02, M-42). */
@Injectable()
export class MortalityPhotosService implements OnModuleInit {
  constructor(
    private readonly media: MediaDirectoryService,
    private readonly records: DailyRecordsRepository,
  ) {}

  onModuleInit(): void {
    this.media.register({
      purpose: 'MORTALITY',
      uploadCapability: 'daily.create',
      viewCapability: 'daily.view',
      placesOf: (tx, tenantId, media) => this.records.placesOfPhoto(tx, tenantId, media),
    });
  }

  async assertAttachable(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    photos: readonly CausePhotos[],
  ): Promise<void> {
    const ids = photos.flatMap((p) => p.mediaIds);
    await this.media.assertAttachable(tx, ctx, tenantId, 'MORTALITY', ids, 'photoMediaIds');
  }

  statuses(
    tx: TxClient,
    tenantId: string,
    entries: readonly EntryRow[],
  ): Promise<ReadonlyMap<string, MediaStatus>> {
    const ids = entries.flatMap((e) => e.photos.flatMap((p) => p.mediaIds));
    return this.media.statuses(tx, tenantId, ids);
  }
}
