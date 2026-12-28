import { type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { warningMessage, type WarningCode } from '../../../shared';
import { type SavedDailyEntryResponse } from '../dto/daily-record.response';

/** The saved entry, with the warnings the person should see (APIEndpoint §9.1). */
export function savedEntryEnvelope(
  ctx: RequestContext,
  saved: SavedDailyEntryResponse,
): Envelope<SavedDailyEntryResponse> {
  const codes: WarningCode[] = [
    ...(saved.lateApprovalStatus === 'PENDING' ? (['LATE_ENTRY'] as const) : []),
    ...(saved.conflictFlag ? (['CONFLICT_FLAGGED'] as const) : []),
  ];
  const warnings = codes.map((code) => ({ code, message: warningMessage(code, ctx.lang) }));
  return new Envelope(saved, undefined, warnings);
}
