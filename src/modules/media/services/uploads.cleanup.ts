import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { SYSTEM_DB, TenantPrismaService } from '../../../infrastructure/prisma';
import { CleanupService } from '../../../infrastructure/queue';
import { STORAGE_PORT, type StoragePort } from '../../../infrastructure/storage';
import { MediaRepository } from '../repositories/media.repository';
import { allChunks } from './uploads.service';

const PAGE = 100;

/**
 * Deletes uploads that nobody went on with for 24 hours, with their chunks. A record may already name the
 * file; it then says "not here yet" as before, and the device can start the same file again.
 */
@Injectable()
export class UploadsCleanup implements OnModuleInit {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly media: MediaRepository,
    private readonly cleanup: CleanupService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
  ) {}

  onModuleInit(): void {
    this.cleanup.register('media_upload', (now) => this.run(now));
  }

  private async run(now: Date): Promise<number> {
    let deleted = 0;
    for (let ids = await this.next(now); ids.length > 0; ids = await this.next(now)) {
      for (const id of ids) if (await this.remove(id, now)) deleted += 1;
    }
    return deleted;
  }

  private next(now: Date): Promise<string[]> {
    return this.db.run(SYSTEM_DB, (tx) => this.media.abandoned(tx, now, PAGE));
  }

  /** The chunks go before the commit: when that fails, the row is still there and the next run repeats it. */
  private remove(id: string, now: Date): Promise<boolean> {
    return this.db.run(SYSTEM_DB, async (tx) => {
      const upload = await this.media.deleteAbandoned(tx, id, now);
      if (!upload) return false;
      await this.storage.delete('media', allChunks({ id, ...upload }));
      return true;
    });
  }
}
