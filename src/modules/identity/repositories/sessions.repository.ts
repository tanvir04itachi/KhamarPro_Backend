import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

export interface DeviceInput {
  readonly id: string;
  readonly userId: string;
  readonly name: string | null;
  readonly platform: 'ANDROID' | 'WEB';
  readonly appVersion: string | null;
  readonly seenAt: Date;
}

export interface NewRefreshToken {
  readonly id: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly tokenHash: string;
  readonly familyId: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

export interface DeviceRow {
  readonly id: string;
  readonly name: string | null;
  readonly platform: string | null;
  readonly appVersion: string | null;
  readonly lastSeenAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface RefreshTokenRow {
  readonly id: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly familyId: string;
  readonly expiresAt: Date;
  readonly rotatedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly deviceRevokedAt: Date | null;
}

export interface PushDevice {
  readonly userId: string;
  readonly token: string;
  readonly lastSeenAt: Date;
}

/** device and refresh_token access, in the auth service context. */
@Injectable()
export class SessionsRepository {
  /**
   * Registers the install, or hands it to the user who just logged in on it (shared phones). A new
   * login on a revoked device is allowed and clears the revocation; its old sessions stay revoked.
   */
  async upsertDevice(db: TxClient, device: DeviceInput): Promise<void> {
    await db.device.upsert({
      where: { id: device.id },
      create: {
        id: device.id,
        userId: device.userId,
        name: device.name,
        platform: device.platform,
        appVersion: device.appVersion,
        lastSeenAt: device.seenAt,
      },
      update: {
        userId: device.userId,
        ...(device.name !== null ? { name: device.name } : {}),
        platform: device.platform,
        ...(device.appVersion !== null ? { appVersion: device.appVersion } : {}),
        lastSeenAt: device.seenAt,
        revokedAt: null,
      },
    });
  }

  /** The user's devices, newest use first. Works in the user's own context (own_device_select). */
  async listDevices(db: TxClient, userId: string): Promise<DeviceRow[]> {
    return db.device.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        platform: true,
        appVersion: true,
        lastSeenAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'asc' }],
    });
  }

  /**
   * Ends a device (FR-USR-05): marks it revoked and revokes every refresh token on it, so the access
   * check refuses its sessions at once. False when the device is not the user's. Auth service context.
   */
  async revokeDevice(db: TxClient, userId: string, deviceId: string, at: Date): Promise<boolean> {
    const device = await db.device.findFirst({
      where: { id: deviceId, userId },
      select: { revokedAt: true },
    });
    if (!device) return false;
    if (!device.revokedAt) await db.device.update({ where: { id: deviceId }, data: { revokedAt: at } });
    await db.refreshToken.updateMany({ where: { deviceId, revokedAt: null }, data: { revokedAt: at } });
    return true;
  }

  /** One token names one install: it leaves the device it was on before, such as after a reinstall. */
  async setPushToken(
    db: TxClient,
    d: {
      readonly userId: string;
      readonly deviceId: string;
      readonly token: string;
      readonly platform: string;
    },
  ): Promise<void> {
    await db.device.updateMany({
      where: { pushToken: d.token, id: { not: d.deviceId } },
      data: { pushToken: null },
    });
    await db.device.updateMany({
      where: { id: d.deviceId, userId: d.userId, revokedAt: null },
      data: { pushToken: d.token, platform: d.platform },
    });
  }

  async forgetPushToken(db: TxClient, token: string): Promise<void> {
    await db.device.updateMany({ where: { pushToken: token }, data: { pushToken: null } });
  }

  /** Only devices with a login that still works: nobody gets news of a farm after signing out. */
  async pushDevices(db: TxClient, userIds: readonly string[], now: Date): Promise<PushDevice[]> {
    const rows = await db.device.findMany({
      where: { userId: { in: [...userIds] }, revokedAt: null, pushToken: { not: null } },
      select: {
        userId: true,
        pushToken: true,
        lastSeenAt: true,
        refreshTokens: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          select: { userId: true },
        },
      },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'asc' }],
    });
    return rows.flatMap(({ userId, pushToken, lastSeenAt, refreshTokens }) =>
      pushToken !== null && refreshTokens.some((t) => t.userId === userId)
        ? [{ userId, token: pushToken, lastSeenAt }]
        : [],
    );
  }

  async touchDevice(db: TxClient, id: string, at: Date): Promise<void> {
    await db.device.update({ where: { id }, data: { lastSeenAt: at } });
  }

  async createRefreshToken(db: TxClient, token: NewRefreshToken): Promise<void> {
    await db.refreshToken.create({ data: token });
  }

  /** The token with its device, locked so two refreshes of one token cannot both succeed. */
  async getForUpdate(db: TxClient, tokenHash: string): Promise<RefreshTokenRow | null> {
    const rows = await db.$queryRaw<
      {
        id: string;
        user_id: string;
        device_id: string;
        family_id: string;
        expires_at: Date;
        rotated_at: Date | null;
        revoked_at: Date | null;
        device_revoked_at: Date | null;
      }[]
    >(Prisma.sql`
      SELECT t.id::text, t.user_id::text, t.device_id::text, t.family_id::text, t.expires_at,
             t.rotated_at, t.revoked_at, d.revoked_at AS device_revoked_at
      FROM refresh_token t JOIN device d ON d.id = t.device_id
      WHERE t.token_hash = ${tokenHash}
      FOR UPDATE OF t`);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          deviceId: row.device_id,
          familyId: row.family_id,
          expiresAt: row.expires_at,
          rotatedAt: row.rotated_at,
          revokedAt: row.revoked_at,
          deviceRevokedAt: row.device_revoked_at,
        }
      : null;
  }

  async markRotated(db: TxClient, id: string, at: Date): Promise<void> {
    await db.refreshToken.update({ where: { id }, data: { rotatedAt: at } });
  }

  /**
   * Reuse of a rotated token (NFR-SEC-03): the whole family and every session of the device end, and
   * the reused row is flagged for the audit trail.
   */
  async revokeAfterReuse(db: TxClient, token: RefreshTokenRow, at: Date): Promise<void> {
    await db.refreshToken.update({ where: { id: token.id }, data: { reuseDetectedAt: at } });
    await db.refreshToken.updateMany({
      where: {
        revokedAt: null,
        OR: [{ familyId: token.familyId }, { deviceId: token.deviceId }],
      },
      data: { revokedAt: at },
    });
  }
}
