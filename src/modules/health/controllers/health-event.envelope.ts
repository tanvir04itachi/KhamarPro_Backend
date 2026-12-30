import { type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { warningMessage } from '../../../shared';
import { type HealthEventDetailResponse } from '../dto/health-event.dto';
import { healthEventWarnings } from '../services/health-events.service';

/** The saved record with its warnings. */
export function healthEventEnvelope(
  ctx: RequestContext,
  saved: HealthEventDetailResponse,
): Envelope<HealthEventDetailResponse> {
  const warnings = healthEventWarnings(saved).map((code) => ({
    code,
    message: warningMessage(code, ctx.lang),
  }));
  return new Envelope(saved, undefined, warnings);
}
