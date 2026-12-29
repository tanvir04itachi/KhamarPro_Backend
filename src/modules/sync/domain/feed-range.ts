import { type FeedRange } from './sync.types';

/** Prisma condition for the rows of a feed range; every synced table has these columns. */
export function inFeedRange(range: FeedRange): {
  tenantId: string;
  syncSeq: { gt: bigint; lte: bigint };
} {
  return { tenantId: range.tenantId, syncSeq: { gt: range.after, lte: range.upTo } };
}
