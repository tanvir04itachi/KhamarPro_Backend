import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CreateGrantDto, GrantResponse } from '../dto/grant.dto';
import { GrantsService } from '../services/grants.service';

/** Time-limited consultant access (APIEndpoint §4, FR-USR-06, W-13). OWNER only. */
@ApiTags('access-grants')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('access-grants')
export class AccessGrantsController {
  constructor(private readonly grants: GrantsService) {}

  @Get()
  @Capability('user.manage')
  @ApiOperation({ summary: 'Grants of this tenant with status ACTIVE, EXPIRING_SOON, EXPIRED or REVOKED' })
  @ApiResponse({ status: 200, type: [GrantResponse] })
  async list(@Ctx() ctx: RequestContext): Promise<GrantResponse[]> {
    return this.grants.list(ctx);
  }

  @Post()
  @HttpCode(201)
  @Capability('user.manage')
  @ApiOperation({
    summary: 'Let a vet see chosen farms until a date',
    description:
      'The vet needs an account (400 noAccount) and must not be a member (alreadyMember); one live grant ' +
      'per vet (alreadyGranted); expiresAt in the future and at most 90 days ahead.',
  })
  @ApiResponse({ status: 201, type: GrantResponse })
  async create(@Ctx() ctx: RequestContext, @Body() dto: CreateGrantDto): Promise<GrantResponse> {
    return this.grants.create(ctx, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Capability('user.manage')
  @ApiOperation({ summary: 'Revoke a grant; the vet loses access on the next request' })
  @ApiResponse({ status: 204 })
  async revoke(@Ctx() ctx: RequestContext, @Param('id', IdParamPipe) id: string): Promise<void> {
    await this.grants.revoke(ctx, id);
  }
}
