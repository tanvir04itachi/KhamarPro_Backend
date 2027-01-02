import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  DealerLinkResponse,
  FarmerViewResponse,
  InviteFarmerDto,
  ListLinksQuery,
  SharedBatchResponse,
} from '../dto/link.dto';
import { DealerLinksService } from '../services/dealer-links.service';

/** Farmers of the dealer (APIEndpoint §22; D-02, D-04). */
@ApiTags('dealer')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('dealer/links')
export class DealerLinksController {
  constructor(private readonly links: DealerLinksService) {}

  @Get()
  @Capability('dealer_link.view')
  @ApiOperation({ summary: 'Farmers of the dealer with what they owe, newest first' })
  @ApiResponse({ status: 200, type: [DealerLinkResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListLinksQuery): Promise<Envelope<unknown>> {
    const page = await this.links.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('dealer_link.manage')
  @ApiOperation({
    summary: 'Invite a farmer by mobile number: SMS and, with a farm on KhamarPro, a consent request',
    description:
      'The owner decides what to share (POST /consent-requests/{id}/accept); the link is ACTIVE from then ' +
      'on. Who signs up later gets the request then. 400 alreadyInvited, alreadyLinked; 20 a day per dealer.',
  })
  @ApiResponse({ status: 201, type: DealerLinkResponse })
  invite(@Ctx() ctx: RequestContext, @Body() dto: InviteFarmerDto): Promise<DealerLinkResponse> {
    return this.links.invite(ctx, dto);
  }

  @Post(':linkId/resend')
  @HttpCode(200)
  @Capability('dealer_link.manage')
  @ApiOperation({ summary: 'Send the SMS of an open invitation again, a day later at the earliest' })
  @ApiResponse({ status: 200, type: DealerLinkResponse })
  resend(
    @Ctx() ctx: RequestContext,
    @Param('linkId', IdParamPipe) linkId: string,
  ): Promise<DealerLinkResponse> {
    return this.links.resend(ctx, linkId);
  }

  @Get(':linkId/farmer')
  @Capability('dealer_link.view')
  @ApiOperation({
    summary: 'The farmer, as far as the farm shares it: 403 CONSENT_REQUIRED, 410 CONSENT_REVOKED',
  })
  @ApiResponse({ status: 200, type: FarmerViewResponse })
  farmer(
    @Ctx() ctx: RequestContext,
    @Param('linkId', IdParamPipe) linkId: string,
  ): Promise<FarmerViewResponse> {
    return this.links.farmer(ctx, linkId);
  }

  @Get(':linkId/batches')
  @Capability('dealer_link.view')
  @ApiOperation({ summary: 'Batches the farm shares (BATCH_STATUS), running ones first, at most 200' })
  @ApiResponse({ status: 200, type: [SharedBatchResponse] })
  batches(
    @Ctx() ctx: RequestContext,
    @Param('linkId', IdParamPipe) linkId: string,
  ): Promise<SharedBatchResponse[]> {
    return this.links.batches(ctx, linkId);
  }
}
