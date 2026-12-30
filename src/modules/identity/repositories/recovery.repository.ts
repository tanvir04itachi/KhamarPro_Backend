import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

export interface NewRecoveryCode {
  readonly id: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly issuedBy: string;
  readonly codeHash: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

export interface LiveRecoveryCode {
  readonly id: string;
  readonly codeHash: string;
}

/** recovery_code and login_attempt access (FR-USR-08). */
@Injectable()
export class RecoveryRepository {
  /** Runs in the issuing owner's tenant context. */
  async create(db: TxClient, code: NewRecoveryCode): Promise<void> {
    await db.recoveryCode.create({ data: code });
  }

  /**
   * The newest unused, unexpired code of the user, locked against a concurrent redeem. Issuing a new
   * code therefore replaces the older ones. Auth service context.
   */
  async newestLive(db: TxClient, userId: string, now: Date): Promise<LiveRecoveryCode | null> {
    const rows = await db.$queryRaw<{ id: string; code_hash: string }[]>(Prisma.sql`
      SELECT id::text, code_hash FROM recovery_code
       WHERE user_id = ${userId}::uuid AND used_at IS NULL AND expires_at > ${now}
       ORDER BY created_at DESC, id DESC
       LIMIT 1
       FOR UPDATE`);
    const row = rows[0];
    return row ? { id: row.id, codeHash: row.code_hash } : null;
  }

  async markUsed(db: TxClient, id: string, at: Date): Promise<void> {
    await db.recoveryCode.update({ where: { id }, data: { usedAt: at } });
  }

  /** Redemption attempts from one IP since a time, and the oldest of them (per-IP limit). */
  async attemptsSince(db: TxClient, ip: string, since: Date): Promise<{ n: number; oldest: Date | null }> {
    const [row] = await db.$queryRaw<{ n: number; oldest: Date | null }[]>`
      SELECT count(*)::int AS n, min(created_at) AS oldest
        FROM login_attempt WHERE kind = 'RECOVERY' AND ip = ${ip} AND created_at > ${since}`;
    return { n: row?.n ?? 0, oldest: row?.oldest ?? null };
  }

  async deleteAttemptsBefore(db: TxClient, before: Date): Promise<number> {
    return (await db.loginAttempt.deleteMany({ where: { createdAt: { lt: before } } })).count;
  }

  async recordAttempt(db: TxClient, attempt: { id: string; ip: string | null; at: Date }): Promise<void> {
    await db.loginAttempt.create({
      data: { id: attempt.id, kind: 'RECOVERY', ip: attempt.ip, createdAt: attempt.at },
    });
  }
}
