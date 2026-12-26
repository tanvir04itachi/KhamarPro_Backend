import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type AppConfig } from '../../../config/configuration';

export interface JwtKeys {
  readonly kid: string;
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
}

export const JWT_KEYS = Symbol('JWT_KEYS');

/** PEMs in env vars are one line with "\n" escapes (EnvironmentAndDeployment §2). */
const unescapePem = (pem: string): string => pem.replace(/\\n/g, '\n');

/**
 * RS256 keys from JWT_PRIVATE_KEY / JWT_PUBLIC_KEY, or, locally, from keys/jwt-private.pem and
 * keys/jwt-public.pem written by scripts/gen-jwt-keys.sh. Returns null when there are none: the app
 * still boots (boot check, /health) and the auth endpoints answer 503 until keys exist.
 */
export function loadJwtKeys(config: AppConfig, keysDir = join(process.cwd(), 'keys')): JwtKeys | null {
  let privatePem = config.env.JWT_PRIVATE_KEY;
  let publicPem = config.env.JWT_PUBLIC_KEY;
  if ((!privatePem || !publicPem) && config.appEnv === 'local') {
    const privateFile = join(keysDir, 'jwt-private.pem');
    const publicFile = join(keysDir, 'jwt-public.pem');
    if (existsSync(privateFile) && existsSync(publicFile)) {
      privatePem = readFileSync(privateFile, 'utf8');
      publicPem = readFileSync(publicFile, 'utf8');
    }
  }
  if (!privatePem || !publicPem) return null;
  return {
    kid: config.env.JWT_KID,
    privateKey: createPrivateKey(unescapePem(privatePem)),
    publicKey: createPublicKey(unescapePem(publicPem)),
  };
}
