import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AUTH_DB_ROLE, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { DATA_OWNERSHIP_VERSION, founderRole, type SignupTenantType } from '../domain/signup.rules';
import { type TenantSummary, type UserRow, UsersRepository } from '../repositories/users.repository';
import { OtpRepository } from '../repositories/otp.repository';
import { AUTH_CONTEXT, type OtpIssued, type OtpRequestInput, OtpService } from './otp.service';
import { type DeviceInfo, SessionService, type TokenPair } from './session.service';
import { TokenService } from './token.service';

export interface LoginResult extends TokenPair {
  readonly user: { readonly id: string; readonly name: string | null; readonly language: string };
  readonly tenants: readonly TenantSummary[];
}

export interface SignupPending {
  readonly signupToken: string;
  readonly isNewUser: true;
}

export interface VerifyInput {
  readonly otpRequestId: string;
  readonly code: string;
  readonly device: DeviceInfo;
}

export interface SignupInput {
  readonly signupToken: string;
  readonly name: string;
  readonly language: 'bn' | 'en';
  readonly numerals: 'BN' | 'LATN';
  readonly tenantType: SignupTenantType;
  readonly tenantName: string;
  readonly acceptedDataOwnershipVersion: string;
  /** Platform and app version of the device that verified the OTP (from the request headers). */
  readonly platform: DeviceInfo['platform'];
  readonly appVersion: string | null;
}

/**
 * OTP login and signup (APIEndpoint §3.1–3.3; FR-TEN-01, FR-TEN-08, FR-USR-01). Signup creates the
 * tenant, the founder and the founder's membership, and records the data-ownership version accepted.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly otp: OtpService,
    private readonly otps: OtpRepository,
    private readonly users: UsersRepository,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async requestOtp(input: OtpRequestInput): Promise<OtpIssued> {
    // No OTP is spent while the server cannot finish a login.
    this.tokens.assertReady();
    return this.otp.requestOtp(input);
  }

  /** POST /auth/otp/verify: tokens for a known number, a signup token for a new one. */
  async verifyOtp(input: VerifyInput): Promise<LoginResult | SignupPending> {
    this.tokens.assertReady();
    const verified = await this.otp.verifyOtp(input.otpRequestId, input.code);
    const user = await this.db.run(AUTH_CONTEXT, (tx) => this.users.findByMobile(tx, verified.mobile));
    if (!user) {
      return {
        signupToken: this.tokens.signSignup({
          otpRequestId: verified.otpRequestId,
          deviceId: input.device.deviceId,
          deviceName: input.device.deviceName,
        }),
        isNewUser: true,
      };
    }
    this.assertCanLogIn(user);
    const pair = await this.db.run(AUTH_CONTEXT, (tx) =>
      this.sessions.startSession(tx, user.id, input.device),
    );
    return this.loginResult(user, pair);
  }

  /** POST /auth/signup with the signup token from verify. One account per verified number. */
  async signup(input: SignupInput): Promise<LoginResult> {
    const claims = this.tokens.verifySignup(input.signupToken);
    if (input.acceptedDataOwnershipVersion !== DATA_OWNERSHIP_VERSION) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'acceptedDataOwnershipVersion', issue: 'notCurrent', current: DATA_OWNERSHIP_VERSION },
      ]);
    }
    const now = this.clock.now();
    const tenantId = uuid7(now.getTime());
    const userId = uuid7(now.getTime());
    const role = founderRole(input.tenantType);
    const device: DeviceInfo = {
      deviceId: claims.deviceId,
      deviceName: claims.deviceName,
      platform: input.platform,
      appVersion: input.appVersion,
    };

    try {
      return await this.db.run({ tenantId, userId, role: AUTH_DB_ROLE }, async (tx) => {
        const otp = await this.otps.findConsumed(tx, claims.otpRequestId);
        if (!otp || otp.purpose === 'RESET') throw new DomainError('UNAUTHENTICATED');
        // A second signup with the same token, or a number registered meanwhile.
        if (await this.users.findByMobile(tx, otp.mobile)) throw new DomainError('UNAUTHENTICATED');
        const user = await this.users.createAccount(tx, {
          userId,
          mobile: otp.mobile,
          name: input.name,
          language: input.language,
          numerals: input.numerals,
          tenantId,
          tenantType: input.tenantType,
          tenantName: input.tenantName,
          dataOwnershipVersion: input.acceptedDataOwnershipVersion,
          role,
          membershipId: uuid7(now.getTime()),
        });
        const pair = await this.sessions.startSession(tx, user.id, device);
        return {
          ...pair,
          user: { id: user.id, name: user.name, language: user.language },
          tenants: [{ id: tenantId, type: input.tenantType, name: input.tenantName, role }],
        };
      });
    } catch (error) {
      // Two signups racing for one number: the unique mobile index lets exactly one through.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('UNAUTHENTICATED');
      }
      throw error;
    }
  }

  async refresh(refreshToken: string, deviceId: string): Promise<TokenPair> {
    return this.sessions.refresh(refreshToken, deviceId);
  }

  private assertCanLogIn(user: UserRow): void {
    if (user.status !== 'ACTIVE') throw new DomainError('UNAUTHENTICATED');
    const now = this.clock.now();
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      throw new DomainError('ACCOUNT_LOCKED', [
        { issue: 'lockedUntil', until: user.lockedUntil.toISOString() },
      ]);
    }
  }

  private async loginResult(user: UserRow, pair: TokenPair): Promise<LoginResult> {
    const tenants = await this.db.run({ tenantId: null, userId: user.id, role: AUTH_DB_ROLE }, (tx) =>
      this.users.activeTenants(tx, user.id),
    );
    return { ...pair, user: { id: user.id, name: user.name, language: user.language }, tenants };
  }
}
