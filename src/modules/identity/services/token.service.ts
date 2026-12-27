import { Inject, Injectable, Logger } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { SIGNUP_WINDOW_SEC } from '../domain/otp.rules';
import { JWT_KEYS, type JwtKeys } from '../security/jwt-keys';
import { JwtError, signJwt, verifyJwt } from '../security/jwt';

const ISSUER = 'khamarpro';
export const ACCESS_AUDIENCE = 'khamarpro-api';
const SIGNUP_AUDIENCE = 'khamarpro-signup';
const SIGNUP_PREFIX = 'st_';

export interface AccessTokenInput {
  readonly userId: string;
  /** The login session (refresh token family). */
  readonly sessionId: string;
  readonly deviceId: string;
}

export interface SignupClaims {
  readonly otpRequestId: string;
  readonly deviceId: string;
  readonly deviceName: string | null;
}

/**
 * Signs RS256 access tokens (claims sub, sid, did, iat, exp; no roles, SecurityAndAccessControl §2.3)
 * and the short-lived signup token that proves a verified number. Without keys every call answers
 * 503, so a fresh checkout still boots.
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    @Inject(JWT_KEYS) private readonly keys: JwtKeys | null,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    if (!keys) {
      this.logger.warn('No JWT keys (run scripts/gen-jwt-keys.sh): auth endpoints answer 503');
    }
  }

  get accessTtlSec(): number {
    return this.config.env.ACCESS_TOKEN_TTL_SEC;
  }

  private requireKeys(): JwtKeys {
    if (!this.keys) throw new DomainError('SERVICE_UNAVAILABLE', [{ field: 'jwtKeys', issue: 'missing' }]);
    return this.keys;
  }

  private nowSec(): number {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  /** Fails fast with 503 before an OTP is spent when the server cannot issue tokens. */
  assertReady(): void {
    this.requireKeys();
  }

  signAccess(input: AccessTokenInput): string {
    const keys = this.requireKeys();
    const iat = this.nowSec();
    return signJwt(
      {
        iss: ISSUER,
        aud: ACCESS_AUDIENCE,
        sub: input.userId,
        sid: input.sessionId,
        did: input.deviceId,
        iat,
        exp: iat + this.accessTtlSec,
      },
      keys.privateKey,
      keys.kid,
    );
  }

  signSignup(claims: SignupClaims): string {
    const keys = this.requireKeys();
    const iat = this.nowSec();
    const jwt = signJwt(
      {
        iss: ISSUER,
        aud: SIGNUP_AUDIENCE,
        sub: claims.otpRequestId,
        did: claims.deviceId,
        ...(claims.deviceName !== null ? { dn: claims.deviceName } : {}),
        iat,
        exp: iat + SIGNUP_WINDOW_SEC,
      },
      keys.privateKey,
      keys.kid,
    );
    return `${SIGNUP_PREFIX}${jwt}`;
  }

  /**
   * Verifies an access token's signature, issuer, audience and expiry. Expired → 401 TOKEN_EXPIRED
   * (the client refreshes); anything else → 401 UNAUTHENTICATED. Whether the session is still live is
   * checked by AccessService.
   */
  verifyAccess(token: string): AccessTokenInput {
    const keys = this.requireKeys();
    try {
      const claims = verifyJwt(token, keys.publicKey, {
        kid: keys.kid,
        issuer: ISSUER,
        audience: ACCESS_AUDIENCE,
        nowSec: this.nowSec(),
      });
      const sid = claims['sid'];
      const did = claims['did'];
      if (typeof sid !== 'string' || typeof did !== 'string') throw new JwtError('MALFORMED');
      return { userId: claims.sub, sessionId: sid, deviceId: did };
    } catch (error) {
      if (error instanceof JwtError) {
        throw new DomainError(error.reason === 'EXPIRED' ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED');
      }
      throw error;
    }
  }

  /** Any problem with the signup token is 401 UNAUTHENTICATED: the client restarts with a new OTP. */
  verifySignup(token: string): SignupClaims {
    const keys = this.requireKeys();
    if (!token.startsWith(SIGNUP_PREFIX)) throw new DomainError('UNAUTHENTICATED');
    try {
      const claims = verifyJwt(token.slice(SIGNUP_PREFIX.length), keys.publicKey, {
        kid: keys.kid,
        issuer: ISSUER,
        audience: SIGNUP_AUDIENCE,
        nowSec: this.nowSec(),
      });
      const did = claims['did'];
      const dn = claims['dn'];
      if (typeof did !== 'string') throw new JwtError('MALFORMED');
      return { otpRequestId: claims.sub, deviceId: did, deviceName: typeof dn === 'string' ? dn : null };
    } catch (error) {
      if (error instanceof JwtError) throw new DomainError('UNAUTHENTICATED');
      throw error;
    }
  }
}
