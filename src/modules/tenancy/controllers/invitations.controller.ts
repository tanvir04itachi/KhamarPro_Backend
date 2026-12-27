import { Body, Controller, Headers, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';

import { Ctx, Public, type RequestContext } from '../../../common/auth';
import { clientPlatform, deliverTokens, LoginResponse } from '../../identity';
import { InvitationSignupDto } from '../dto/invitation-signup.dto';
import { AcceptInvitationResponse } from '../dto/users.dto';
import { InvitationsService } from '../services/invitations.service';

/**
 * The invitee's side (APIEndpoint §4, W-12 /invite/[token]). Expired and used links answer 400
 * VALIDATION_FAILED with details issue `expired` / `used`; an unknown link or another number's link 404.
 */
@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post(':token/accept')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Join the inviting tenant (signed-in user whose number was invited)',
    description: 'No X-Tenant-Id. Returns the tenant to switch to.',
  })
  @ApiResponse({ status: 200, type: AcceptInvitationResponse })
  async accept(@Ctx() ctx: RequestContext, @Param('token') token: string): Promise<AcceptInvitationResponse> {
    return this.invitations.accept(ctx, token);
  }

  @Post(':token/signup')
  @Public()
  @HttpCode(201)
  @ApiHeader({ name: 'X-Client', required: false, description: '"web" for the cookie-based refresh token' })
  @ApiHeader({ name: 'X-App-Version', required: false })
  @ApiOperation({
    summary: 'A new number creates its account and joins the inviting tenant',
    description:
      'The signup token comes from POST /auth/otp/verify on the invited number. No tenant of its own is ' +
      'created, so no data-ownership statement. Returns tokens as /auth/signup.',
  })
  @ApiResponse({ status: 201, type: LoginResponse })
  async signup(
    @Param('token') token: string,
    @Body() dto: InvitationSignupDto,
    @Headers('x-client') client: string | undefined,
    @Headers('x-app-version') appVersion: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.invitations.signup(token, {
      signupToken: dto.signupToken,
      name: dto.name,
      language: dto.language,
      numerals: dto.numerals,
      platform: clientPlatform(client),
      appVersion: appVersion?.slice(0, 32) ?? null,
    });
    return deliverTokens(result, client, res);
  }
}
