import { Injectable } from '@nestjs/common';
import { type MediaPurpose, type MediaStatus } from '@prisma/client';
import { type Capability } from '@khamarpro/shared';

import { type BatchPlace, type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { MediaRepository, type MediaRow } from '../repositories/media.repository';

/**
 * The module whose records show the files of one purpose. Access to a file follows its record
 * (SecurityAndAccessControl §8), and only that module knows the record.
 */
export interface MediaOwner {
  readonly purpose: MediaPurpose;
  readonly uploadCapability: Capability;
  readonly viewCapability: Capability;
  /**
   * Where the records stand that name this file; empty when there is none yet. Count only records written
   * by the uploader: naming the file of somebody else must not open it.
   */
  placesOf(
    tx: TxClient,
    tenantId: string,
    media: Pick<MediaRow, 'id' | 'uploadedBy'>,
  ): Promise<readonly BatchPlace[]>;
}

/** What other modules need to show files on their records. */
@Injectable()
export class MediaDirectoryService {
  private readonly owners = new Map<MediaPurpose, MediaOwner>();

  constructor(private readonly media: MediaRepository) {}

  register(owner: MediaOwner): void {
    this.owners.set(owner.purpose, owner);
  }

  /** Undefined until the module with the records of this purpose is built. */
  owner(purpose: MediaPurpose): MediaOwner | undefined {
    return this.owners.get(purpose);
  }

  /**
   * The member may put these files on a record. A file that is not here yet is fine: the record often
   * arrives first (SyncProtocol §9). So is a rejected one, or a bad photo would block the whole record.
   */
  async assertAttachable(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    purpose: MediaPurpose,
    ids: readonly string[],
    field: string,
  ): Promise<void> {
    const rows = await this.media.findMany(tx, tenantId, ids);
    const wrong = rows.filter((m) => m.uploadedBy !== ctx.userId || m.purpose !== purpose).map((m) => m.id);
    if (wrong.length > 0) {
      throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notFound', mediaIds: wrong }]);
    }
  }

  /** Files that did not arrive yet are missing from the map. */
  async statuses(
    tx: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, MediaStatus>> {
    const rows = await this.media.findMany(tx, tenantId, [...new Set(ids)]);
    return new Map(rows.map((m) => [m.id, m.status]));
  }
}
