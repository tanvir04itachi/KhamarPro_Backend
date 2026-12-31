import { createVerify, generateKeyPairSync } from 'node:crypto';

import { FixedClock } from '../../shared/time/clock';
import { FakePushAdapter } from './fake.adapter';
import { FcmPushAdapter, parseFcmAccount } from './fcm.adapter';
import { LogPushAdapter } from './log.adapter';
import { createPushAdapter } from './push.module';
import { type PushMessage } from './push.port';

const NOW = '2026-12-28T00:00:00Z';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const ACCOUNT = { projectId: 'khamar-test', clientEmail: 'push@khamar-test.example', privateKey: pem };
const JSON_KEY = JSON.stringify({ client_email: ACCOUNT.clientEmail, private_key: pem });
const MESSAGE: PushMessage = {
  token: 'token-1',
  title: 'মৃত্যুহার বৃদ্ধি',
  body: 'শেড ১',
  data: { alertId: 'a1' },
  urgent: true,
  collapseKey: 'a1',
};

interface Call {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}
type Answer = { status: number; body: unknown } | Error;

const ACCESS: Answer = { status: 200, body: { access_token: 'access-1', expires_in: 3600 } };
const SENT: Answer = { status: 200, body: { name: 'projects/khamar-test/messages/1' } };

/** Answers the requests in order and keeps them. */
function world(...answers: Answer[]) {
  const calls: Call[] = [];
  const clock = new FixedClock(NOW);
  const http = ((url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: init.body });
    const next = answers.shift();
    if (!next) throw new Error('unexpected request');
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(new Response(JSON.stringify(next.body), { status: next.status }));
  }) as unknown as typeof fetch;
  return { calls, clock, fcm: new FcmPushAdapter(ACCOUNT, clock, http) };
}

const fcmError = (status: number, errorCode?: string): Answer => ({
  status,
  body: { error: { status: 'X', ...(errorCode ? { details: [{ '@type': 't' }, { errorCode }] } : {}) } },
});

describe('FcmPushAdapter', () => {
  it('signs in with the service account and sends the message', async () => {
    const { fcm, calls } = world(ACCESS, SENT);
    expect(await fcm.send(MESSAGE)).toEqual({ providerId: 'projects/khamar-test/messages/1' });
    const [login, message] = calls;
    expect(login?.url).toBe('https://oauth2.googleapis.com/token');
    const assertion = new URLSearchParams(login?.body).get('assertion') ?? '';
    const [head = '', claims = '', signature = ''] = assertion.split('.');
    expect(createVerify('sha256').update(`${head}.${claims}`).verify(publicKey, signature, 'base64url')).toBe(
      true,
    );
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      iss: ACCOUNT.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: Date.parse(NOW) / 1000,
      exp: Date.parse(NOW) / 1000 + 3600,
    });
    expect(message?.url).toBe('https://fcm.googleapis.com/v1/projects/khamar-test/messages:send');
    expect(message?.headers['authorization']).toBe('Bearer access-1');
    expect(JSON.parse(message?.body ?? '')).toEqual({
      message: {
        token: 'token-1',
        notification: { title: MESSAGE.title, body: MESSAGE.body },
        data: { alertId: 'a1' },
        android: { priority: 'HIGH', collapse_key: 'a1', ttl: '86400s', notification: { tag: 'a1' } },
      },
    });
  });

  it('keeps the access token for nearly an hour', async () => {
    const { fcm, calls, clock } = world(ACCESS, SENT, SENT, ACCESS, SENT);
    await fcm.send(MESSAGE);
    clock.advance(54 * 60 * 1000);
    await fcm.send(MESSAGE);
    expect(calls).toHaveLength(3);
    clock.advance(60 * 1000);
    await fcm.send(MESSAGE);
    expect(calls).toHaveLength(5);
  });

  it.each([
    [fcmError(404, 'UNREGISTERED'), 'TOKEN_GONE', false],
    [fcmError(403, 'SENDER_ID_MISMATCH'), 'TOKEN_GONE', false],
    [fcmError(400, 'INVALID_ARGUMENT'), 'HTTP_400', false],
    [fcmError(403), 'HTTP_403', false],
    [fcmError(429, 'QUOTA_EXCEEDED'), 'HTTP_429', true],
    [fcmError(503, 'UNAVAILABLE'), 'HTTP_503', true],
    [new Error('socket'), 'UNREACHABLE', true],
  ])('%j becomes %s', async (answer, code, retryable) => {
    await expect(world(ACCESS, answer).fcm.send(MESSAGE)).rejects.toMatchObject({ code, retryable });
  });

  it('signs in again after a refused access token, and tries a failed login later', async () => {
    const { fcm, calls } = world(ACCESS, fcmError(401), ACCESS, SENT);
    await expect(fcm.send(MESSAGE)).rejects.toMatchObject({ code: 'HTTP_401', retryable: true });
    await fcm.send(MESSAGE);
    expect(calls).toHaveLength(4);
    const refused = world({ status: 400, body: { error: 'invalid_grant' } }).fcm;
    await expect(refused.send(MESSAGE)).rejects.toMatchObject({ code: 'AUTH_FAILED', retryable: true });
  });
});

describe('createPushAdapter', () => {
  const env = (PUSH_PROVIDER: 'fake' | 'log' | 'fcm', json?: string) => ({
    PUSH_PROVIDER,
    FCM_PROJECT_ID: 'khamar-test',
    FCM_SERVICE_ACCOUNT_JSON: json,
  });
  const clock = new FixedClock(NOW);

  it('picks the adapter', () => {
    expect(createPushAdapter(env('fake'), clock)).toBeInstanceOf(FakePushAdapter);
    expect(createPushAdapter(env('log'), clock)).toBeInstanceOf(LogPushAdapter);
    expect(createPushAdapter(env('fcm', JSON_KEY), clock)).toBeInstanceOf(FcmPushAdapter);
  });

  it.each(['', 'null', '{}', '{"client_email":"a","private_key":"b"}'])(
    'refuses %j as a key file, without repeating it',
    (json) => {
      expect(parseFcmAccount(json, 'p')).toBeNull();
      expect(() => createPushAdapter(env('fcm', json), clock)).toThrow(
        'FCM_SERVICE_ACCOUNT_JSON is not the key file of a service account',
      );
    },
  );
});
