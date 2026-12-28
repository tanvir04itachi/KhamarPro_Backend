import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { generateRecoveryCode, RECOVERY_CODE_TTL_SEC } from '../domain/recovery.rules';
import { RecoveryRepository } from '../repositories/recovery.repository';
import { hashOtp } from '../security/codes';
import { otpPepper } from './otp.service';

export interface IssueRecoveryInput {
  readonly tenantId: string;
  readonly userId: string;
  readonly issuedBy: string;
}

export interface IssuedRecoveryCode {
  /** Shown once to the owner, who reads it to the member; only its HMAC is stored. */
  readonly code: string;
  readonly expiresAt: Date;
}

/**
 * Issues owner-issued recovery codes (FR-USR-08, SecurityAndAccessControl §2.4). The tenancy module
 * checks that the member belongs to the tenant and calls this in the same transaction. Redemption is
 * POST /auth/recovery-code/redeem (AuthService).
 */
@Injectable()
export class RecoveryService {
  private readonly pepper: string;

  constructor(
    private readonly codes: RecoveryRepository,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.pepper = otpPepper(config);
  }

  /** Runs in the owner's tenant-context transaction. */
  async issue(tx: TxClient, input: IssueRecoveryInput): Promise<IssuedRecoveryCode> {
    const now = this.clock.now();
    const code = generateRecoveryCode();
    const expiresAt = new Date(now.getTime() + RECOVERY_CODE_TTL_SEC * 1000);
    await this.codes.create(tx, {
      id: uuid7(now.getTime()),
      tenantId: input.tenantId,
      userId: input.userId,
      issuedBy: input.issuedBy,
      codeHash: hashOtp(this.pepper, input.userId, code),
      expiresAt,
      createdAt: now,
    });
    return { code, expiresAt };
  }
}
