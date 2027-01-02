import { Body, Controller, Get, Headers, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { expectedVersion } from '../../../common/http/if-match';
import { InvitationsService, MembersService, TeamMemberResponse } from '../../tenancy';
import { dealerOf } from '../domain/dealer-of';
import { DealerProfileResponse, InviteStaffDto, UpdateDealerProfileDto } from '../dto/profile.dto';
import { DealerProfileService } from '../services/dealer-profile.service';

/** The shop and who works there (APIEndpoint §22; D-01). DEALER_ADMIN. */
@ApiTags('dealer')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('dealer')
export class DealerProfileController {
  constructor(
    private readonly profiles: DealerProfileService,
    private readonly members: MembersService,
    private readonly invitations: InvitationsService,
  ) {}

  @Get('profile')
  @Capability('dealer_profile.manage')
  @ApiOperation({ summary: 'The shop: name, place, products' })
  @ApiResponse({ status: 200, type: DealerProfileResponse })
  get(@Ctx() ctx: RequestContext): Promise<DealerProfileResponse> {
    return this.profiles.get(ctx);
  }

  @Patch('profile')
  @Capability('dealer_profile.manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit the shop',
    description: 'Fields left out stay; null clears an optional one.',
  })
  @ApiResponse({ status: 200, type: DealerProfileResponse })
  update(
    @Ctx() ctx: RequestContext,
    @Body() dto: UpdateDealerProfileDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<DealerProfileResponse> {
    return this.profiles.update(ctx, dto, expectedVersion(ifMatch, dto.version));
  }

  @Get('staff')
  @Capability('user.view')
  @ApiOperation({ summary: 'Members of the shop and open invitations' })
  @ApiResponse({ status: 200, type: [TeamMemberResponse] })
  async staff(@Ctx() ctx: RequestContext): Promise<TeamMemberResponse[]> {
    dealerOf(ctx);
    return this.members.list(ctx);
  }

  @Post('staff')
  @Capability('user.manage')
  @ApiOperation({
    summary: 'Invite a DEALER_STAFF member by SMS',
    description: 'As POST /users/invitations. Members are deactivated with the routes under /users.',
  })
  @ApiResponse({ status: 201, type: TeamMemberResponse })
  async invite(@Ctx() ctx: RequestContext, @Body() dto: InviteStaffDto): Promise<TeamMemberResponse> {
    dealerOf(ctx);
    return this.invitations.create(ctx, { mobile: dto.mobile, role: 'DEALER_STAFF', farmIds: [] });
  }
}
