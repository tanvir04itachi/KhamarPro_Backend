import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { type TxClient, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { SessionsRepository } from '../repositories/sessions.repository';
import { UsersRepository } from '../repositories/users.repository';
import { hashToken, randomToken } from '../security/codes';
import { AUTH_CONTEXT } from './otp.service';
import { TokenService } from './token.service';

export interface DeviceInfo {
  readonly deviceId: string;
  readonly deviceName: string | null;
  readonly platform: 'ANDROID' | 'WEB';
  readonly appVersion: string | null;
}

export interface TokenPair {
  readonly accessToken: string;
  readonly accessExpiresIn: number;
  readonly refreshToken: string;
  readonly refreshExpiresIn: number;
}

type RefreshOutcome =
  | { readonly ok: true; readonly pair: TokenPair }
  | { readonly ok: false; readonly code: 'UNAUTHENTICATED' | 'REFRESH_REUSED' };

const REFRESH_PREFIX = 'rt_';

/**
 * Sessions bound to a device (NFR-SEC-03, SecurityAndAccessControl §2.3): a 15-minute access token and
 * an opaque 30-day sliding refresh token, stored hashed. Every refresh rotates the token; presenting a
 * rotated token again revokes the family and every session of that device (REFRESH_REUSED).
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly sessions: SessionsRepository,
    private readonly users: UsersRepository,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private get refreshTtlSec(): number {
    return this.config.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
  }

  /** Starts a new login session inside the caller's auth-context transaction. */
  async startSession(tx: TxClient, userId: string, device: DeviceInfo): Promise<TokenPair> {
    const now = this.clock.now();
    await this.sessions.upsertDevice(tx, {
      id: device.deviceId,
      userId,
      name: device.deviceName,
      platform: device.platform,
      appVersion: device.appVersion,
      seenAt: now,
    });
    return this.issue(tx, userId, device.deviceId, uuid7(now.getTime()), now);
  }

  private async issue(
    tx: TxClient,
    userId: string,
    deviceId: string,
    familyId: string,
    now: Date,
  ): Promise<TokenPair> {
    const refreshToken = randomToken(REFRESH_PREFIX);
    await this.sessions.createRefreshToken(tx, {
      id: uuid7(now.getTime()),
      userId,
      deviceId,
      tokenHash: hashToken(refreshToken),
      familyId,
      expiresAt: new Date(now.getTime() + this.refreshTtlSec * 1000),
      createdAt: now,
    });
    return {
      accessToken: this.tokens.signAccess({ userId, sessionId: familyId, deviceId }),
      accessExpiresIn: this.tokens.accessTtlSec,
      refreshToken,
      refreshExpiresIn: this.refreshTtlSec,
    };
  }

  /** POST /auth/refresh: a new pair for a valid, unrotated token presented from its own device. */
  async refresh(refreshToken: string, deviceId: string): Promise<TokenPair> {
    this.tokens.assertReady();
    const now = this.clock.now();
    const outcome = await this.db.run(AUTH_CONTEXT, async (tx): Promise<RefreshOutcome> => {
      if (!refreshToken.startsWith(REFRESH_PREFIX)) return { ok: false, code: 'UNAUTHENTICATED' };
      const token = await this.sessions.getForUpdate(tx, hashToken(refreshToken));
      if (!token) return { ok: false, code: 'UNAUTHENTICATED' };
      // Device binding: a token copied to another install is refused, without touching the session.
      if (token.deviceId !== deviceId) return { ok: false, code: 'UNAUTHENTICATED' };
      if (token.rotatedAt !== null) {
        await this.sessions.revokeAfterReuse(tx, token, now);
        return { ok: false, code: 'REFRESH_REUSED' };
      }
      if (token.revokedAt !== null || token.deviceRevokedAt !== null)
        return { ok: false, code: 'UNAUTHENTICATED' };
      if (token.expiresAt.getTime() <= now.getTime()) return { ok: false, code: 'UNAUTHENTICATED' };
      const user = await this.users.findById(tx, token.userId);
      if (!user || user.status !== 'ACTIVE') return { ok: false, code: 'UNAUTHENTICATED' };

      await this.sessions.markRotated(tx, token.id, now);
      await this.sessions.touchDevice(tx, deviceId, now);
      return { ok: true, pair: await this.issue(tx, token.userId, deviceId, token.familyId, now) };
    });
    // Reuse revocation is committed before the error leaves (see otp.service for the same pattern).
    if (!outcome.ok) throw new DomainError(outcome.code);
    return outcome.pair;
  }
}
