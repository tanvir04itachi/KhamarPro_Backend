import { type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { warningMessage } from '../../../shared';
import { type HealthEventDetailResponse } from '../dto/health-event.dto';

/** The saved record, with a warning when it used more than the stock had (BR-03). */
export function healthEventEnvelope(
  ctx: RequestContext,
  saved: HealthEventDetailResponse,
): Envelope<HealthEventDetailResponse> {
  const code = 'NEGATIVE_STOCK_OVERRIDE';
  const warnings = saved.negativeStock ? [{ code, message: warningMessage(code, ctx.lang) } as const] : [];
  return new Envelope(saved, undefined, warnings);
}
