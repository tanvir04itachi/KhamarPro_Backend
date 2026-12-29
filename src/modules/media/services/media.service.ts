import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, canSeeUnit, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { STORAGE_PORT, type StoragePort } from '../../../infrastructure/storage';
import { DomainError } from '../../../shared/errors/domain-error';
import { MediaRepository, type MediaRow } from '../repositories/media.repository';
import { THUMB_TYPE } from './image-processor';
import { MediaDirectoryService } from './media-directory.service';

/** SecurityAndAccessControl §8. */
const LINK_TTL_SEC = 5 * 60;

@Injectable()
export class MediaService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly media: MediaRepository,
    private readonly directory: MediaDirectoryService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
  ) {}

  /** A short-lived link to the file or its thumbnail, after checking the access. */
  async link(ctx: RequestContext, tenantId: string, id: string, kind: 'file' | 'thumb'): Promise<string> {
    const media = await this.db.run(toDbContext(ctx), async (tx) => {
      const row = await this.media.find(tx, tenantId, id);
      if (!row) throw new DomainError('NOT_FOUND');
      await this.assertVisible(tx, ctx, tenantId, row);
      return row;
    });
    if (media.storageKey === null) {
      throw new DomainError('NOT_FOUND', [{ field: 'id', issue: 'notReady', status: media.status }]);
    }
    const key = kind === 'file' ? media.storageKey : media.thumbKey;
    if (key === null) throw new DomainError('NOT_FOUND', [{ field: 'id', issue: 'noThumbnail' }]);
    const contentType = kind === 'file' ? media.mime : THUMB_TYPE;
    return this.storage.signedUrl('media', key, { ttlSec: LINK_TTL_SEC, contentType });
  }

  /** Like the record that shows it. Before there is one, only the uploader sees the file. */
  private async assertVisible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    media: MediaRow,
  ): Promise<void> {
    const owner = this.directory.owner(media.purpose);
    const places = owner ? await owner.placesOf(tx, tenantId, media) : [];
    if (!owner || places.length === 0) {
      if (media.uploadedBy !== ctx.userId) throw new DomainError('NOT_FOUND');
      return;
    }
    if (!ctx.capabilities.has(owner.viewCapability)) {
      throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'capability', capability: owner.viewCapability }]);
    }
    const seen = places.find((p) => canSeeUnit(ctx.farmAccess, p.farmId, p.unitId));
    assertCanSeePlace(ctx.farmAccess, seen ?? places[0] ?? null);
  }
}
