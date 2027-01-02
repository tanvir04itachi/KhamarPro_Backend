import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { DisputesService, RaiseDisputeDto, SavedEntryResponse } from '../../dealer';

/** The farm does not agree with a line of the dealer (APIEndpoint §23, FR-DLR-06). OWNER. */
@ApiTags('dealer-accounts')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('dealer-ledger-entries')
export class LedgerDisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Post(':entryId/dispute')
  @HttpCode(200)
  @Capability('dealer_ledger.dispute')
  @ApiOperation({
    summary: 'Dispute a line of the dealer, with a note',
    description: 'Both sides see it. The balance stays until the dealer corrects the line. One at a time.',
  })
  @ApiResponse({ status: 200, type: SavedEntryResponse })
  dispute(
    @Ctx() ctx: RequestContext,
    @Param('entryId', IdParamPipe) entryId: string,
    @Body() dto: RaiseDisputeDto,
  ): Promise<SavedEntryResponse> {
    return this.disputes.raise(ctx, entryId, dto.note);
  }
}
