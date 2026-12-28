import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CreateInvitationDto, RecoveryCodeResponse, TeamMemberResponse } from '../dto/users.dto';
import { InvitationsService } from '../services/invitations.service';
import { MembersService } from '../services/members.service';

/** The team of the active tenant (APIEndpoint §4; FR-USR-03, -05, -08). */
@ApiTags('users')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('users')
export class UsersController {
  constructor(
    private readonly members: MembersService,
    private readonly invitations: InvitationsService,
  ) {}

  @Get()
  @Capability('user.view')
  @ApiOperation({ summary: 'Members and pending invitations (OWNER, MANAGER)' })
  @ApiResponse({ status: 200, type: [TeamMemberResponse] })
  async list(@Ctx() ctx: RequestContext): Promise<TeamMemberResponse[]> {
    return this.members.list(ctx);
  }

  @Post('invitations')
  @HttpCode(201)
  @Capability('user.manage')
  @ApiOperation({
    summary: 'Invite a number with a role and farms (FR-USR-03, M-14)',
    description:
      'Sends an SMS with a 7-day link. 400 VALIDATION_FAILED alreadyMember / alreadyInvited; ' +
      '429 RATE_LIMITED after 20 invitations a day.',
  })
  @ApiResponse({ status: 201, type: TeamMemberResponse })
  async invite(@Ctx() ctx: RequestContext, @Body() dto: CreateInvitationDto): Promise<TeamMemberResponse> {
    return this.invitations.create(ctx, dto);
  }

  @Post(':userId/deactivate')
  @HttpCode(200)
  @Capability('user.manage')
  @ApiOperation({
    summary: 'End a member’s access to this tenant; history is kept (FR-USR-05)',
    description: 'Not for yourself or an OWNER. Takes effect on the member’s next request.',
  })
  @ApiResponse({ status: 200, type: TeamMemberResponse })
  async deactivate(
    @Ctx() ctx: RequestContext,
    @Param('userId', IdParamPipe) userId: string,
  ): Promise<TeamMemberResponse> {
    return this.members.deactivate(ctx, userId);
  }

  @Post(':userId/reactivate')
  @HttpCode(200)
  @Capability('user.manage')
  @ApiOperation({ summary: 'Give a deactivated member access again' })
  @ApiResponse({ status: 200, type: TeamMemberResponse })
  async reactivate(
    @Ctx() ctx: RequestContext,
    @Param('userId', IdParamPipe) userId: string,
  ): Promise<TeamMemberResponse> {
    return this.members.reactivate(ctx, userId);
  }

  @Delete(':userId/devices/:deviceId')
  @HttpCode(204)
  @Capability('user.manage')
  @ApiOperation({ summary: 'Sign one of a member’s devices out (FR-USR-05)' })
  @ApiResponse({ status: 204 })
  async revokeDevice(
    @Ctx() ctx: RequestContext,
    @Param('userId', IdParamPipe) userId: string,
    @Param('deviceId', IdParamPipe) deviceId: string,
  ): Promise<void> {
    await this.members.revokeDevice(ctx, userId, deviceId);
  }

  @Post(':userId/recovery-codes')
  @HttpCode(201)
  @Capability('user.manage')
  @ApiOperation({
    summary: 'Issue a one-time login code for a member who cannot receive the SMS (FR-USR-08)',
    description:
      '8 characters, 10 minutes, single use. The member redeems it at POST /auth/recovery-code/redeem.',
  })
  @ApiResponse({ status: 201, type: RecoveryCodeResponse })
  async issueRecoveryCode(
    @Ctx() ctx: RequestContext,
    @Param('userId', IdParamPipe) userId: string,
  ): Promise<RecoveryCodeResponse> {
    return this.members.issueRecoveryCode(ctx, userId);
  }
}
