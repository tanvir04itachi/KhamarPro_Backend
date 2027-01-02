import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { owedBy } from '../../../shared/calculations';
import { DealerLedgerService, DealerLinksService, LedgerPeriodQuery, LedgerResponse } from '../../dealer';
import { tenantOf } from '../../payments';
import { DealerAccountResponse } from '../dto/dealer-account.dto';

/** Dealers of the farm and their accounts (APIEndpoint §23; M-121, W-75). */
@ApiTags('dealer-accounts')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('dealer-accounts')
export class DealerAccountsController {
  constructor(
    private readonly links: DealerLinksService,
    private readonly ledger: DealerLedgerService,
  ) {}

  @Get()
  @Capability('dealer_link.view')
  @ApiOperation({ summary: 'Dealers of the farm, also those that only asked, with what is owed' })
  @ApiResponse({ status: 200, type: [DealerAccountResponse] })
  async list(@Ctx() ctx: RequestContext): Promise<DealerAccountResponse[]> {
    const seesMoney = ctx.capabilities.has('dealer_account.view');
    return (await this.links.ofFarmer(ctx, tenantOf(ctx))).map(({ link, balance }) => ({
      linkId: link.id,
      dealerName: link.dealer.name,
      district: link.dealer.district,
      upazila: link.dealer.upazila,
      status: link.status,
      linkedAt: link.linkedAt?.toISOString() ?? null,
      balance: seesMoney ? balance : null,
      owedBy: seesMoney ? owedBy(balance) : null,
    }));
  }

  @Get(':linkId/ledger')
  @Capability('dealer_account.view')
  @ApiOperation({ summary: 'The same lines the dealer sees (AC-16)' })
  @ApiResponse({ status: 200, type: LedgerResponse })
  async ledgerOf(
    @Ctx() ctx: RequestContext,
    @Param('linkId', IdParamPipe) linkId: string,
    @Query() query: LedgerPeriodQuery,
  ): Promise<Envelope<LedgerResponse>> {
    const { ledger, nextCursor, limit } = await this.ledger.of(ctx, linkId, query);
    return new Envelope(ledger, { nextCursor, limit, total: null });
  }
}
