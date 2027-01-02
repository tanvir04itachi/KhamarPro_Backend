import { type FeedRange } from './sync.types';

/** Prisma condition for the rows of a feed range; every synced table has these columns. */
export function inFeedRange(range: FeedRange): {
  tenantId: string;
  syncSeq: { gt: bigint; lte: bigint };
} {
  return { tenantId: range.tenantId, syncSeq: { gt: range.after, lte: range.upTo } };
}

/** The same for the rows that a dealer and a farm share. */
export function inTwoPartyFeedRange(range: FeedRange): {
  OR: ({ dealerTenantId: string } | { farmerTenantId: string })[];
  syncSeq: { gt: bigint; lte: bigint };
} {
  const { tenantId, after, upTo } = range;
  return {
    OR: [{ dealerTenantId: tenantId }, { farmerTenantId: tenantId }],
    syncSeq: { gt: after, lte: upTo },
  };
}
