import { type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { warningMessage } from '../../../shared';
import { type SavedDailyEntryResponse } from '../dto/daily-record.response';
import { savedEntryWarnings } from '../services/daily-record.view';

/** The saved entry, with the warnings the person should see (APIEndpoint §9.1). */
export function savedEntryEnvelope(
  ctx: RequestContext,
  saved: SavedDailyEntryResponse,
): Envelope<SavedDailyEntryResponse> {
  const warnings = savedEntryWarnings(saved).map((code) => ({
    code,
    message: warningMessage(code, ctx.lang),
  }));
  return new Envelope(saved, undefined, warnings);
}
