import { Body, Controller, Headers, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';

import { Public } from '../../../common/auth';
import { DomainError } from '../../../shared/errors/domain-error';
import { LoginResponse, SignupPendingResponse, TokenPairResponse } from '../dto/auth.response';
import { RefreshDto } from '../dto/refresh.dto';
import { OtpIssuedResponse, RequestOtpDto } from '../dto/request-otp.dto';
import { SignupDto } from '../dto/signup.dto';
import { VerifyOtpDto } from '../dto/verify-otp.dto';
import { AuthService, type LoginResult, type SignupPending } from '../services/auth.service';
import { type DeviceInfo, type TokenPair } from '../services/session.service';

/** Web: the refresh token lives in this cookie instead of the body (APIEndpoint §3.2). */
export const REFRESH_COOKIE = 'kp_refresh';
const COOKIE_PATH = '/api/v1/auth';

const isWeb = (client: string | undefined): boolean => client?.toLowerCase() === 'web';

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/**
 * Auth and session (APIEndpoint §3). Thin: DTO in, service call, response out. For `X-Client: web`
 * the refresh token is moved into an HttpOnly, Secure, SameSite=Strict cookie on /api/v1/auth.
 */
@ApiTags('auth')
@Public()
@ApiHeader({ name: 'X-Client', required: false, description: '"web" for the cookie-based refresh token' })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('otp/request')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Send a login OTP by SMS (FR-TEN-01, FR-USR-01)',
    description:
      'Same answer for registered and new numbers. Limits: 1 per number per 60 s, 3 per number per 10 min, ' +
      '10 per IP per hour (429 RATE_LIMITED, details.retryAfterSec). Locally the code is printed in the log.',
  })
  @ApiResponse({ status: 200, type: OtpIssuedResponse })
  @ApiResponse({ status: 429, description: 'RATE_LIMITED' })
  async requestOtp(@Body() dto: RequestOtpDto, @Req() req: Request): Promise<OtpIssuedResponse> {
    return this.auth.requestOtp({ mobile: dto.mobile, purpose: dto.purpose, ip: req.ip ?? null });
  }

  @Post('otp/verify')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Verify the OTP: tokens for a known number, a signup token for a new one',
    description: '5 wrong codes end the OTP. 400 OTP_INVALID / OTP_EXPIRED, 423 ACCOUNT_LOCKED.',
  })
  @ApiHeader({ name: 'X-App-Version', required: false })
  @ApiResponse({ status: 200, type: LoginResponse, description: 'Existing user (or SignupPendingResponse)' })
  @ApiResponse({ status: 400, description: 'OTP_INVALID or OTP_EXPIRED' })
  async verifyOtp(
    @Body() dto: VerifyOtpDto,
    @Headers('x-client') client: string | undefined,
    @Headers('x-app-version') appVersion: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse | SignupPendingResponse> {
    const device: DeviceInfo = {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName ?? null,
      platform: isWeb(client) ? 'WEB' : 'ANDROID',
      appVersion: appVersion?.slice(0, 32) ?? null,
    };
    const result: LoginResult | SignupPending = await this.auth.verifyOtp({
      otpRequestId: dto.otpRequestId,
      code: dto.code,
      device,
    });
    return 'signupToken' in result ? result : this.deliver(result, client, res);
  }

  @Post('signup')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Create the user and the first tenant; accept the data-ownership statement (FR-TEN-01, FR-TEN-08)',
    description:
      'The founder becomes OWNER (farm), DEALER_ADMIN or PROGRAMME_MANAGER. Returns tokens as verify.',
  })
  @ApiResponse({ status: 201, type: LoginResponse })
  @ApiResponse({ status: 401, description: 'Signup token missing, expired or already used' })
  async signup(
    @Body() dto: SignupDto,
    @Headers('x-client') client: string | undefined,
    @Headers('x-app-version') appVersion: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.auth.signup({
      signupToken: dto.signupToken,
      name: dto.name,
      language: dto.language,
      numerals: dto.numerals,
      tenantType: dto.tenantType,
      tenantName: dto.tenantName,
      acceptedDataOwnershipVersion: dto.acceptedDataOwnershipVersion,
      platform: isWeb(client) ? 'WEB' : 'ANDROID',
      appVersion: appVersion?.slice(0, 32) ?? null,
    });
    return this.deliver(result, client, res);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Rotate the refresh token (NFR-SEC-03)',
    description: 'The old token stops working. Reusing a rotated token revokes every session of the device.',
  })
  @ApiResponse({ status: 200, type: TokenPairResponse })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED or REFRESH_REUSED' })
  async refresh(
    @Body() dto: RefreshDto,
    @Headers('x-client') client: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenPairResponse> {
    const token = dto.refreshToken ?? (isWeb(client) ? readCookie(req, REFRESH_COOKIE) : undefined);
    if (!token) throw new DomainError('UNAUTHENTICATED');
    const pair = await this.auth.refresh(token, dto.deviceId);
    return this.deliver(pair, client, res);
  }

  /** Mobile gets the refresh token in the body; the web gets it as an HttpOnly cookie only. */
  private deliver<T extends TokenPair>(result: T, client: string | undefined, res: Response): T {
    if (!isWeb(client)) return result;
    res.cookie(REFRESH_COOKIE, result.refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: COOKIE_PATH,
      maxAge: result.refreshExpiresIn * 1000,
    });
    const { refreshToken: _omitted, ...rest } = result;
    return rest as T;
  }
}
