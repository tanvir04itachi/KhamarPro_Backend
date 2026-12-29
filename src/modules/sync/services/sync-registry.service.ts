import { Injectable } from '@nestjs/common';
import { type SyncEntity } from '@khamarpro/shared';

import { type SyncEntityHandler, type SyncFeed } from '../domain/sync.types';

/** The entities that sync, each registered by the module that owns it (onModuleInit). */
@Injectable()
export class SyncRegistryService {
  private readonly handlers = new Map<SyncEntity, SyncEntityHandler>();
  private readonly feeds = new Map<SyncEntity, SyncFeed>();

  registerHandler(handler: SyncEntityHandler): void {
    if (this.handlers.has(handler.entity)) throw new Error(`Two sync handlers for ${handler.entity}`);
    this.handlers.set(handler.entity, handler);
  }

  registerFeed(feed: SyncFeed): void {
    if (this.feeds.has(feed.entity)) throw new Error(`Two sync feeds for ${feed.entity}`);
    this.feeds.set(feed.entity, feed);
  }

  handler(entity: SyncEntity): SyncEntityHandler | undefined {
    return this.handlers.get(entity);
  }

  allFeeds(): readonly SyncFeed[] {
    return [...this.feeds.values()];
  }
}
