import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { AcceptConsentRequestDto, ConsentRequestResponse, ConsentResponse } from '../dto/consent.dto';
import { ConsentRequestsService } from '../services/consent-requests.service';

/** Partners that ask to see data of the farm (APIEndpoint §5; M-118). OWNER only. */
@ApiTags('consents')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('consent-requests')
export class ConsentRequestsController {
  constructor(private readonly requests: ConsentRequestsService) {}

  @Get()
  @Capability('consent.manage')
  @ApiOperation({ summary: 'Open requests, newest first' })
  @ApiResponse({ status: 200, type: [ConsentRequestResponse] })
  async list(@Ctx() ctx: RequestContext): Promise<ConsentRequestResponse[]> {
    return this.requests.pending(ctx);
  }

  @Post(':id/accept')
  @HttpCode(200)
  @Capability('consent.manage')
  @ApiOperation({
    summary: 'Share with the partner',
    description:
      'Without scopes: exactly what was asked. The owner may choose others from availableScopes, and only ' +
      'some farms. 400 alreadyDecided when it was answered before.',
  })
  @ApiResponse({ status: 200, type: ConsentResponse })
  async accept(
    @Ctx() ctx: RequestContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: AcceptConsentRequestDto,
  ): Promise<ConsentResponse> {
    return this.requests.accept(ctx, id, dto);
  }

  @Post(':id/decline')
  @HttpCode(204)
  @Capability('consent.manage')
  @ApiOperation({ summary: 'Share nothing with the partner' })
  @ApiResponse({ status: 204 })
  async decline(@Ctx() ctx: RequestContext, @Param('id', IdParamPipe) id: string): Promise<void> {
    await this.requests.decline(ctx, id);
  }
}
