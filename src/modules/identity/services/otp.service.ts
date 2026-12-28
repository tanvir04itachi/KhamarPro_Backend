import { Inject, Injectable } from '@nestjs/common';
import { type OtpPurpose } from '@prisma/client';
import { toBnDigits } from '@khamarpro/shared';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { SMS_PORT, type SmsPort } from '../../../integrations/sms';
import { AUTH_DB_ROLE, type DbContext, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  OTP_IP_WINDOW_SEC,
  OTP_MAX_ATTEMPTS,
  OTP_MOBILE_WINDOW_SEC,
  OTP_RESEND_AFTER_SEC,
  otpRetryAfterSec,
  otpUsability,
} from '../domain/otp.rules';
import { isLocked, LOCKOUT_MAX_FAILURES, lockDetails, lockedUntilAfter } from '../domain/lockout.rules';
import { OtpRepository } from '../repositories/otp.repository';
import { UsersRepository } from '../repositories/users.repository';
import { generateOtpCode, hashOtp, sameDigest } from '../security/codes';

export const AUTH_CONTEXT: DbContext = { tenantId: null, userId: null, role: AUTH_DB_ROLE };

/** The fixed local code (OTP_DEV_FIXED=true, refused outside APP_ENV=local). */
export const DEV_FIXED_OTP = '123456';

/** Only reachable in local and test: production refuses an OTP_PEPPER under 16 characters. */
const LOCAL_PEPPER = 'khamarpro-local-otp-pepper';

/** The HMAC key for OTP and recovery-code hashes. */
export function otpPepper(config: AppConfig): string {
  return config.env.OTP_PEPPER ?? LOCAL_PEPPER;
}

export interface OtpRequestInput {
  readonly mobile: string;
  readonly purpose: OtpPurpose;
  readonly ip: string | null;
}

export interface OtpIssued {
  readonly otpRequestId: string;
  readonly expiresInSec: number;
  readonly resendAfterSec: number;
  readonly channel: 'SMS';
}

export interface VerifiedOtp {
  readonly otpRequestId: string;
  readonly mobile: string;
}

type VerifyOutcome =
  | { readonly ok: true; readonly otp: VerifiedOtp }
  | { readonly ok: false; readonly code: 'OTP_INVALID' | 'OTP_EXPIRED' }
  | { readonly ok: false; readonly code: 'ACCOUNT_LOCKED'; readonly until: Date };

/**
 * OTP request and verification (FR-USR-01, NFR-SEC-01; SecurityAndAccessControl §2.1). The answer to
 * a request is the same for registered and new numbers. Limits: one OTP per number per 60 s, 3 per
 * number per 10 min, 10 per IP per hour (APIEndpoint §35), counted from otp_request so they survive
 * restarts; 5 wrong codes end an OTP. A wrong code for a registered number also counts towards the
 * account lockout (FR-USR-04): 5 in a row lock the account for 15 minutes.
 */
@Injectable()
export class OtpService {
  private readonly pepper: string;

  constructor(
    private readonly db: TenantPrismaService,
    private readonly otps: OtpRepository,
    private readonly users: UsersRepository,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.pepper = otpPepper(config);
  }

  async requestOtp(input: OtpRequestInput): Promise<OtpIssued> {
    const now = this.clock.now();
    const ttlSec = this.config.env.OTP_TTL_SEC;
    const code = this.config.env.OTP_DEV_FIXED ? DEV_FIXED_OTP : generateOtpCode();

    const created = await this.db.run(AUTH_CONTEXT, async (tx) => {
      await this.otps.lockMobile(tx, input.mobile);
      const counts = await this.otps.counts(
        tx,
        input.mobile,
        input.ip,
        new Date(now.getTime() - OTP_MOBILE_WINDOW_SEC * 1000),
        new Date(now.getTime() - OTP_IP_WINDOW_SEC * 1000),
      );
      const retryAfterSec = otpRetryAfterSec(counts, now);
      if (retryAfterSec > 0) return { retryAfterSec };
      const id = uuid7(now.getTime());
      await this.otps.create(tx, {
        id,
        mobile: input.mobile,
        purpose: input.purpose,
        codeHash: hashOtp(this.pepper, id, code),
        expiresAt: new Date(now.getTime() + ttlSec * 1000),
        ip: input.ip,
        createdAt: now,
      });
      return { id };
    });

    if ('retryAfterSec' in created) {
      throw new DomainError('RATE_LIMITED', [{ issue: 'retryAfter', retryAfterSec: created.retryAfterSec }]);
    }

    // Sent after commit: a failed send leaves an unused OTP, never a sent code without a row.
    const minutes = toBnDigits(String(Math.ceil(ttlSec / 60)));
    await this.sms.send({
      to: input.mobile,
      purpose: 'OTP',
      text: `খামারপ্রো কোড: ${toBnDigits(code)}। ${minutes} মিনিটের মধ্যে দিন। কাউকে বলবেন না। KhamarPro code: ${code}`,
    });

    return {
      otpRequestId: created.id,
      expiresInSec: ttlSec,
      resendAfterSec: OTP_RESEND_AFTER_SEC,
      channel: 'SMS',
    };
  }

  /**
   * Checks a code for a LOGIN or SIGNUP OTP and consumes it. A wrong code is counted even though the
   * call fails: the outcome is decided inside the transaction and the error thrown after commit.
   * A locked account gets ACCOUNT_LOCKED before its code is looked at, and the OTP stays unused.
   */
  async verifyOtp(otpRequestId: string, code: string): Promise<VerifiedOtp> {
    const now = this.clock.now();
    const outcome = await this.db.run(AUTH_CONTEXT, async (tx): Promise<VerifyOutcome> => {
      const otp = await this.otps.getForUpdate(tx, otpRequestId);
      // RESET OTPs belong to /auth/password/reset (B11) and never log anyone in.
      if (!otp || otp.purpose === 'RESET') return { ok: false, code: 'OTP_INVALID' };
      const usability = otpUsability(otp, now);
      if (usability === 'USED_UP') return { ok: false, code: 'OTP_INVALID' };
      if (usability === 'EXPIRED') return { ok: false, code: 'OTP_EXPIRED' };
      const user = await this.users.findByMobile(tx, otp.mobile);
      if (user?.lockedUntil && isLocked(user.lockedUntil, now)) {
        return { ok: false, code: 'ACCOUNT_LOCKED', until: user.lockedUntil };
      }
      if (!sameDigest(otp.codeHash, hashOtp(this.pepper, otp.id, code))) {
        await this.otps.recordWrongCode(tx, otp.id);
        const until = user
          ? await this.users.recordFailure(tx, user.id, LOCKOUT_MAX_FAILURES, lockedUntilAfter(now))
          : null;
        return until ? { ok: false, code: 'ACCOUNT_LOCKED', until } : { ok: false, code: 'OTP_INVALID' };
      }
      await this.otps.consume(tx, otp.id, now);
      if (user) await this.users.resetFailures(tx, user.id);
      return { ok: true, otp: { otpRequestId: otp.id, mobile: otp.mobile } };
    });
    if (!outcome.ok && outcome.code === 'ACCOUNT_LOCKED') {
      throw new DomainError('ACCOUNT_LOCKED', lockDetails(outcome.until));
    }
    if (!outcome.ok) {
      throw new DomainError(outcome.code, [
        { field: 'code', issue: 'rejected', maxAttempts: OTP_MAX_ATTEMPTS },
      ]);
    }
    return outcome.otp;
  }
}
