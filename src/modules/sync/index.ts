/** Public API of the sync module (CodingStandards §3: other modules import only from here). */
export { SyncModule } from './sync.module';
export { SyncRegistryService } from './services/sync-registry.service';
export { inFeedRange, inTwoPartyFeedRange } from './domain/feed-range';
export { assertParentPlace, idIn, omit } from './domain/payload';
export {
  type FeedChange,
  type FeedRange,
  type Payload,
  type Saved,
  type SaveReview,
  type SyncEntityHandler,
  type SyncFeed,
} from './domain/sync.types';
