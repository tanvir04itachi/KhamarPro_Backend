import { type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { warningMessage } from '../../../shared';
import { type SavedSaleResponse } from '../dto/sale.dto';
import { saleWarnings } from '../services/sales.service';

/** The saved sale with its warnings. */
export const saleEnvelope = (ctx: RequestContext, sale: SavedSaleResponse): Envelope<SavedSaleResponse> =>
  new Envelope(
    sale,
    undefined,
    saleWarnings(sale).map((code) => ({ code, message: warningMessage(code, ctx.lang) })),
  );
