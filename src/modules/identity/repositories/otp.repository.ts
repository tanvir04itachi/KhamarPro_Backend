import { Injectable } from '@nestjs/common';
import { type OtpPurpose, Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type OtpRequestCounts } from '../domain/otp.rules';

export interface OtpRow {
  readonly id: string;
  readonly mobile: string;
  readonly purpose: OtpPurpose;
  readonly codeHash: string;
  readonly attempts: number;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
}

export interface NewOtp {
  readonly id: string;
  readonly mobile: string;
  readonly purpose: OtpPurpose;
  readonly codeHash: string;
  readonly expiresAt: Date;
  readonly ip: string | null;
  readonly createdAt: Date;
}

/** otp_request access; the caller runs it in the auth service context (app.role = AUTH). */
@Injectable()
export class OtpRepository {
  /** Serialises OTP requests for one number until the transaction ends (no double send under load). */
  async lockMobile(db: TxClient, mobile: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp:${mobile}`}))`;
  }

  async counts(
    db: TxClient,
    mobile: string,
    ip: string | null,
    mobileSince: Date,
    ipSince: Date,
  ): Promise<OtpRequestCounts> {
    const [mobileRow] = await db.$queryRaw<{ n: number; newest: Date | null; oldest: Date | null }[]>`
      SELECT count(*)::int AS n, max(created_at) AS newest, min(created_at) AS oldest
      FROM otp_request WHERE mobile = ${mobile} AND created_at > ${mobileSince}`;
    const ipRow = ip
      ? (
          await db.$queryRaw<{ n: number; oldest: Date | null }[]>`
            SELECT count(*)::int AS n, min(created_at) AS oldest
            FROM otp_request WHERE ip = ${ip} AND created_at > ${ipSince}`
        )[0]
      : undefined;
    return {
      forMobile: mobileRow?.n ?? 0,
      lastForMobileAt: mobileRow?.newest ?? null,
      oldestForMobileAt: mobileRow?.oldest ?? null,
      forIp: ipRow?.n ?? 0,
      oldestForIpAt: ipRow?.oldest ?? null,
    };
  }

  async create(db: TxClient, otp: NewOtp): Promise<void> {
    await db.otpRequest.create({ data: { ...otp, channel: 'SMS' } });
  }

  /** The OTP row, locked against concurrent verifies of the same code. */
  async getForUpdate(db: TxClient, id: string): Promise<OtpRow | null> {
    const rows = await db.$queryRaw<
      {
        id: string;
        mobile: string;
        purpose: OtpPurpose;
        code_hash: string;
        attempts: number;
        expires_at: Date;
        consumed_at: Date | null;
      }[]
    >(Prisma.sql`
      SELECT id::text, mobile, purpose, code_hash, attempts, expires_at, consumed_at
      FROM otp_request WHERE id = ${id}::uuid FOR UPDATE`);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          mobile: row.mobile,
          purpose: row.purpose,
          codeHash: row.code_hash,
          attempts: row.attempts,
          expiresAt: row.expires_at,
          consumedAt: row.consumed_at,
        }
      : null;
  }

  /** A consumed OTP, for signup (the signup token names it). */
  async findConsumed(db: TxClient, id: string): Promise<OtpRow | null> {
    const row = await db.otpRequest.findFirst({ where: { id, consumedAt: { not: null } } });
    return row
      ? {
          id: row.id,
          mobile: row.mobile,
          purpose: row.purpose,
          codeHash: row.codeHash,
          attempts: row.attempts,
          expiresAt: row.expiresAt,
          consumedAt: row.consumedAt,
        }
      : null;
  }

  async deleteBefore(db: TxClient, before: Date): Promise<number> {
    return (await db.otpRequest.deleteMany({ where: { createdAt: { lt: before } } })).count;
  }

  async recordWrongCode(db: TxClient, id: string): Promise<void> {
    await db.otpRequest.update({ where: { id }, data: { attempts: { increment: 1 } } });
  }

  async consume(db: TxClient, id: string, at: Date): Promise<void> {
    await db.otpRequest.update({ where: { id }, data: { consumedAt: at } });
  }
}
