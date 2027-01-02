import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { AUTH_DB_ROLE, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { isLocked, LOCKOUT_MAX_FAILURES, lockDetails, lockedUntilAfter } from '../domain/lockout.rules';
import { normalizeRecoveryCode, RECOVERY_IP_LIMIT, RECOVERY_IP_WINDOW_SEC } from '../domain/recovery.rules';
import { DATA_OWNERSHIP_VERSION, founderRole, type SignupTenantType } from '../domain/signup.rules';
import { type TenantSummary, type UserRow, UsersRepository } from '../repositories/users.repository';
import { OtpRepository } from '../repositories/otp.repository';
import { RecoveryRepository } from '../repositories/recovery.repository';
import { hashOtp, sameDigest } from '../security/codes';
import { AUTH_CONTEXT, type OtpIssued, type OtpRequestInput, OtpService, otpPepper } from './otp.service';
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

/** Signup of an invited number (B11): the profile only; the invitation decides the tenant. */
export interface JoinSignupInput {
  readonly signupToken: string;
  readonly name: string;
  readonly language: 'bn' | 'en';
  readonly numerals: 'BN' | 'LATN';
  readonly platform: DeviceInfo['platform'];
  readonly appVersion: string | null;
}

/**
 * Adds the new user to a tenant inside the signup transaction (the tenancy module's invitation
 * acceptance). It may set app.tenant_id; throwing rolls the whole signup back.
 */
export type JoinTenant = (
  tx: TxClient,
  user: { readonly id: string; readonly mobile: string },
) => Promise<TenantSummary>;

export interface RecoveryRedeemInput {
  readonly mobile: string;
  readonly code: string;
  readonly ip: string | null;
  readonly device: DeviceInfo;
}

type RedeemOutcome =
  | { readonly ok: true; readonly user: UserRow; readonly pair: TokenPair }
  | { readonly ok: false; readonly code: 'OTP_INVALID' | 'UNAUTHENTICATED' }
  | { readonly ok: false; readonly code: 'ACCOUNT_LOCKED'; readonly until: Date }
  | { readonly ok: false; readonly code: 'RATE_LIMITED'; readonly retryAfterSec: number };

/**
 * OTP login and signup (APIEndpoint §3.1–3.3; FR-TEN-01, FR-TEN-08, FR-USR-01). Signup creates the
 * tenant, the founder and the founder's membership, and records the data-ownership version accepted.
 * Also the recovery-code login (FR-USR-08) and the signup of an invited number (FR-USR-03).
 */
@Injectable()
export class AuthService {
  private readonly pepper: string;

  constructor(
    private readonly db: TenantPrismaService,
    private readonly otp: OtpService,
    private readonly otps: OtpRepository,
    private readonly users: UsersRepository,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly recovery: RecoveryRepository,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.pepper = otpPepper(config);
  }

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
        const mobile = await this.unregisteredMobile(tx, claims.otpRequestId);
        const user = await this.users.createAccount(tx, {
          userId,
          mobile,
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
        if (input.tenantType === 'FARM') {
          // Dealers may have invited this number before it had a farm.
          await this.outbox.enqueue(tx, 'dealer-invites', { tenantId }, { jobId: `invites:${tenantId}` });
        }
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

  /**
   * POST /invitations/{token}/signup: a new number creates only the user and joins the inviting tenant
   * through `join`, in one transaction. No tenant of its own, so no data-ownership statement.
   */
  async signupAndJoin(input: JoinSignupInput, join: JoinTenant): Promise<LoginResult> {
    const claims = this.tokens.verifySignup(input.signupToken);
    const now = this.clock.now();
    const userId = uuid7(now.getTime());
    const device: DeviceInfo = {
      deviceId: claims.deviceId,
      deviceName: claims.deviceName,
      platform: input.platform,
      appVersion: input.appVersion,
    };
    try {
      return await this.db.run({ tenantId: null, userId, role: AUTH_DB_ROLE }, async (tx) => {
        const mobile = await this.unregisteredMobile(tx, claims.otpRequestId);
        const user = await this.users.createUser(tx, {
          userId,
          mobile,
          name: input.name,
          language: input.language,
          numerals: input.numerals,
        });
        const tenant = await join(tx, { id: user.id, mobile: user.mobile });
        const pair = await this.sessions.startSession(tx, user.id, device);
        return {
          ...pair,
          user: { id: user.id, name: user.name, language: user.language },
          tenants: [tenant],
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('UNAUTHENTICATED');
      }
      throw error;
    }
  }

  /**
   * POST /auth/recovery-code/redeem (FR-USR-08, AC-22): logs a member in with the one-time code their
   * owner issued. A wrong code, an unknown number and a used or expired code all answer OTP_INVALID
   * and count towards the account lockout; 10 attempts per IP per 15 min (APIEndpoint §35).
   */
  async redeemRecoveryCode(input: RecoveryRedeemInput): Promise<LoginResult> {
    this.tokens.assertReady();
    const now = this.clock.now();
    const code = normalizeRecoveryCode(input.code);
    const outcome = await this.db.run(AUTH_CONTEXT, async (tx): Promise<RedeemOutcome> => {
      if (input.ip) {
        const windowMs = RECOVERY_IP_WINDOW_SEC * 1000;
        const recent = await this.recovery.attemptsSince(tx, input.ip, new Date(now.getTime() - windowMs));
        if (recent.n >= RECOVERY_IP_LIMIT) {
          const freeAt = (recent.oldest?.getTime() ?? now.getTime()) + windowMs;
          return {
            ok: false,
            code: 'RATE_LIMITED',
            retryAfterSec: Math.max(1, Math.ceil((freeAt - now.getTime()) / 1000)),
          };
        }
      }
      await this.recovery.recordAttempt(tx, { id: uuid7(now.getTime()), ip: input.ip, at: now });

      const user = await this.users.findByMobile(tx, input.mobile);
      if (!user) return { ok: false, code: 'OTP_INVALID' };
      if (user.lockedUntil && isLocked(user.lockedUntil, now)) {
        return { ok: false, code: 'ACCOUNT_LOCKED', until: user.lockedUntil };
      }
      const live = code ? await this.recovery.newestLive(tx, user.id, now) : null;
      if (!live || !code || !sameDigest(live.codeHash, hashOtp(this.pepper, user.id, code))) {
        const until = await this.users.recordFailure(
          tx,
          user.id,
          LOCKOUT_MAX_FAILURES,
          lockedUntilAfter(now),
        );
        return until ? { ok: false, code: 'ACCOUNT_LOCKED', until } : { ok: false, code: 'OTP_INVALID' };
      }
      await this.recovery.markUsed(tx, live.id, now);
      await this.users.resetFailures(tx, user.id);
      if (user.status !== 'ACTIVE') return { ok: false, code: 'UNAUTHENTICATED' };
      const pair = await this.sessions.startSession(tx, user.id, input.device);
      return { ok: true, user, pair };
    });

    if (outcome.ok) return this.loginResult(outcome.user, outcome.pair);
    switch (outcome.code) {
      case 'ACCOUNT_LOCKED':
        throw new DomainError('ACCOUNT_LOCKED', lockDetails(outcome.until));
      case 'RATE_LIMITED':
        throw new DomainError('RATE_LIMITED', [
          { issue: 'retryAfter', retryAfterSec: outcome.retryAfterSec },
        ]);
      case 'OTP_INVALID':
        throw new DomainError('OTP_INVALID', [{ field: 'code', issue: 'rejected' }]);
      case 'UNAUTHENTICATED':
        throw new DomainError('UNAUTHENTICATED');
    }
  }

  async refresh(refreshToken: string, deviceId: string): Promise<TokenPair> {
    return this.sessions.refresh(refreshToken, deviceId);
  }

  /** The number the signup token's OTP verified; refused once it has an account. */
  private async unregisteredMobile(tx: TxClient, otpRequestId: string): Promise<string> {
    const otp = await this.otps.findConsumed(tx, otpRequestId);
    if (!otp || otp.purpose === 'RESET') throw new DomainError('UNAUTHENTICATED');
    // A second signup with the same token, or a number registered meanwhile.
    if (await this.users.findByMobile(tx, otp.mobile)) throw new DomainError('UNAUTHENTICATED');
    return otp.mobile;
  }

  private assertCanLogIn(user: UserRow): void {
    if (user.status !== 'ACTIVE') throw new DomainError('UNAUTHENTICATED');
    const now = this.clock.now();
    if (user.lockedUntil && isLocked(user.lockedUntil, now)) {
      throw new DomainError('ACCOUNT_LOCKED', lockDetails(user.lockedUntil));
    }
  }

  private async loginResult(user: UserRow, pair: TokenPair): Promise<LoginResult> {
    const tenants = await this.db.run({ tenantId: null, userId: user.id, role: AUTH_DB_ROLE }, (tx) =>
      this.users.activeTenants(tx, user.id),
    );
    return { ...pair, user: { id: user.id, name: user.name, language: user.language }, tenants };
  }
}
