import { createPrivateKey, type KeyObject, sign } from 'node:crypto';

import { type Clock } from '../../shared/time/clock';
import { IntegrationError } from '../integration-error';
import { type PushMessage, type PushPort, type PushResult, TOKEN_GONE } from './push.port';

export interface FcmAccount {
  readonly projectId: string;
  readonly clientEmail: string;
  readonly privateKey: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 5_000;
/** Google gives an access token for an hour; it is renewed a little earlier. */
const EARLY_MS = 5 * 60 * 1000;
/** An alert that could not be delivered for a day is old news; the inbox still has it. */
const TIME_TO_LIVE = '86400s';

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Reads the service account of FCM_SERVICE_ACCOUNT_JSON; null when it is not one. */
export function parseFcmAccount(json: string, projectId: string): FcmAccount | null {
  try {
    const account = JSON.parse(json) as Record<string, unknown> | null;
    const clientEmail = account?.['client_email'];
    const privateKey = account?.['private_key'];
    if (typeof clientEmail !== 'string' || typeof privateKey !== 'string') return null;
    createPrivateKey(privateKey);
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

/** Firebase Cloud Messaging over its HTTP v1 API. */
export class FcmPushAdapter implements PushPort {
  private readonly key: KeyObject;
  private access: { readonly token: string; readonly until: number } | null = null;

  constructor(
    private readonly account: FcmAccount,
    private readonly clock: Clock,
    private readonly http: typeof fetch = fetch,
  ) {
    this.key = createPrivateKey(account.privateKey);
  }

  async send(message: PushMessage): Promise<PushResult> {
    const { token, title, body, data, urgent, collapseKey } = message;
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.account.projectId)}/messages:send`;
    const res = await this.post(url, {
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          data,
          android: {
            priority: urgent ? 'HIGH' : 'NORMAL',
            collapse_key: collapseKey,
            ttl: TIME_TO_LIVE,
            notification: { tag: collapseKey },
          },
        },
      }),
    });
    const answer = await readJson(res);
    if (res.ok && typeof answer['name'] === 'string') return { providerId: answer['name'] };
    if (res.status === 401) this.access = null;
    throw this.failure(res.status, answer);
  }

  private failure(status: number, answer: Record<string, unknown>): IntegrationError {
    const error = (answer['error'] ?? {}) as { readonly details?: readonly Record<string, unknown>[] };
    const code = (error.details ?? []).map((d) => d['errorCode']).find((c) => typeof c === 'string');
    if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') {
      return new IntegrationError('fcm', TOKEN_GONE, false);
    }
    return httpError(status);
  }

  /** The signed request of a service account, exchanged for a token (RFC 7523). */
  private async accessToken(): Promise<string> {
    const now = this.clock.now().getTime();
    if (this.access && now < this.access.until) return this.access.token;
    const iat = Math.floor(now / 1000);
    const claims = { iss: this.account.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 };
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}`;
    const signature = sign('sha256', Buffer.from(unsigned), this.key).toString('base64url');
    const res = await this.post(TOKEN_URL, {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    });
    const answer = await readJson(res);
    const token = answer['access_token'];
    // The key may be replaced or allowed again, so the message is worth another try.
    if (!res.ok || typeof token !== 'string') throw new IntegrationError('fcm', 'AUTH_FAILED', true);
    const seconds = typeof answer['expires_in'] === 'number' ? answer['expires_in'] : 3600;
    this.access = { token, until: now + seconds * 1000 - EARLY_MS };
    return token;
  }

  private async post(
    url: string,
    init: { headers: Record<string, string>; body: string },
  ): Promise<Response> {
    try {
      return await this.http(url, { method: 'POST', ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new IntegrationError('fcm', 'UNREACHABLE', true);
    }
  }
}

const httpError = (status: number): IntegrationError =>
  new IntegrationError('fcm', `HTTP_${status}`, status === 401 || status === 429 || status >= 500);

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await res.json();
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
