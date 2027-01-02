import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { ConsentResponse, UpdateConsentDto } from '../dto/consent.dto';
import { ConsentsService } from '../services/consents.service';

/** What the farm shares with partners (APIEndpoint §5; M-119, W-74, X-16). OWNER only. */
@ApiTags('consents')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get()
  @Capability('consent.manage')
  @ApiOperation({ summary: 'Consents of the farm with status ACTIVE, EXPIRED or REVOKED, newest first' })
  @ApiResponse({ status: 200, type: [ConsentResponse] })
  async list(@Ctx() ctx: RequestContext): Promise<ConsentResponse[]> {
    return this.consents.list(ctx);
  }

  @Patch(':id')
  @Capability('consent.manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Share more, less, or other farms',
    description: 'Counts from the next request of the partner. 410 CONSENT_REVOKED when it has ended.',
  })
  @ApiResponse({ status: 200, type: ConsentResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateConsentDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ConsentResponse> {
    return this.consents.update(ctx, id, dto, expectedVersion(ifMatch, dto.version));
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Capability('consent.manage')
  @ApiOperation({
    summary: 'Stop sharing (NFR-SEC-10, AC-17)',
    description:
      'The partner loses access with the next request; its devices delete the data at the next sync. A ' +
      'repeated call changes nothing.',
  })
  @ApiResponse({ status: 200, type: ConsentResponse })
  async revoke(@Ctx() ctx: RequestContext, @Param('id', IdParamPipe) id: string): Promise<ConsentResponse> {
    return this.consents.revoke(ctx, id);
  }
}
