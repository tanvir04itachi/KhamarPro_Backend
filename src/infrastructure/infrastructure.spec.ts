import { type IncomingMessage, type ServerResponse } from 'node:http';

import pino from 'pino';

import { type AppConfig } from '../config/configuration';
import { DomainError } from '../shared/errors/domain-error';
import { type HealthCheck, HealthService } from './health/health.service';
import { censor, maskMobile, REDACT_PATHS, redactUrl } from './logging/redaction';
import { requestIdFor } from './logging/request-id';
import { type PrismaService } from './prisma/prisma.service';
import { TenantPrismaService } from './prisma/tenant-prisma.service';
import { withTimeout } from './redis/redis.service';

describe('log redaction', () => {
  it('masks mobile numbers as +88017*****678', () => {
    expect(maskMobile('+8801712345678')).toBe('+88017*****678');
    expect(maskMobile('12')).toBe('[REDACTED]');
    expect(maskMobile(42)).toBe('[REDACTED]');
    expect(censor('x', ['body', 'otp'])).toBe('[REDACTED]');
  });

  it('never writes OTPs, tokens, passwords or full mobiles to the log', () => {
    const lines: string[] = [];
    const logger = pino(
      { redact: { paths: [...REDACT_PATHS], censor } },
      { write: (line: string) => void lines.push(line) },
    );
    logger.info({
      req: { headers: { authorization: 'Bearer abc.def', cookie: 'sid=1' } },
      body: { mobile: '+8801712345678', otp: '482913', password: 'p', refreshToken: 'rt', code: '1234' },
    });
    const out = lines.join('');
    for (const secret of ['abc.def', 'sid=1', '+8801712345678', '482913', '"p"', '"rt"', '"1234"']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('+88017*****678');
  });
});

describe('redactUrl', () => {
  it('hides token path segments and keeps the rest', () => {
    expect(redactUrl('/api/v1/invitations/inv_AbC-12_x/accept')).toBe(
      '/api/v1/invitations/[REDACTED]/accept',
    );
    expect(redactUrl('/api/v1/users?limit=20')).toBe('/api/v1/users?limit=20');
    expect(redactUrl('/api/v1/invitations/inv_x/signup?a=1')).toBe(
      '/api/v1/invitations/[REDACTED]/signup?a=1',
    );
    expect(redactUrl('/api/v1/storage/file?key=a&sig=AbC_1&x=2')).toBe(
      '/api/v1/storage/file?key=a&sig=[REDACTED]&x=2',
    );
    expect(redactUrl(undefined)).toBe('');
  });
});

describe('requestIdFor', () => {
  const run = (header?: string) => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => (headers[k] = v) } as unknown as ServerResponse;
    const req = { headers: header === undefined ? {} : { 'x-request-id': header } } as IncomingMessage;
    return { id: requestIdFor(req, res), sent: headers['X-Request-Id'] };
  };

  it('echoes a safe client ID', () => {
    expect(run('abc-123_X.y')).toEqual({ id: 'abc-123_X.y', sent: 'abc-123_X.y' });
  });

  it('replaces a missing or unsafe ID with req_<uuid7>', () => {
    for (const bad of [undefined, '', 'has space', 'x'.repeat(65), '<script>']) {
      const { id, sent } = run(bad);
      expect(id).toMatch(/^req_[0-9a-f-]{36}$/);
      expect(sent).toBe(id);
    }
  });
});

describe('HealthService', () => {
  const config = { version: '0.1.0', appEnv: 'local', pdfRenderer: 'client' } as AppConfig;
  const check = (name: string, fn: () => Promise<void>): HealthCheck => ({ name, check: fn });

  it('reports ok with every check up', async () => {
    const service = new HealthService(config, [
      check('database', () => Promise.resolve()),
      check('redis', () => Promise.resolve()),
    ]);
    await expect(service.report()).resolves.toEqual({
      status: 'ok',
      version: '0.1.0',
      env: 'local',
      pdfRenderer: 'client',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('throws SERVICE_UNAVAILABLE naming the failed checks, without internal error text', async () => {
    const service = new HealthService(config, [
      check('database', () => Promise.reject(new Error('password authentication failed'))),
      check('redis', () => Promise.resolve()),
    ]);
    const error = (await service.report().catch((e: unknown) => e)) as DomainError;
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('SERVICE_UNAVAILABLE');
    expect(error.httpStatus).toBe(503);
    expect(error.details).toEqual([{ field: 'database', issue: 'down' }]);
  });

  it('treats a hanging check as down', async () => {
    jest.useFakeTimers();
    const service = new HealthService(config, [check('redis', () => new Promise<void>(() => undefined))]);
    const pending = service.report().catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(3_001);
    expect(((await pending) as DomainError).details).toEqual([{ field: 'redis', issue: 'down' }]);
    jest.useRealTimers();
  });
});

describe('withTimeout', () => {
  it('resolves fast promises and rejects slow ones', async () => {
    await expect(withTimeout(Promise.resolve(1), 50, 'slow')).resolves.toBe(1);
    await expect(withTimeout(new Promise(() => undefined), 5, 'slow')).rejects.toThrow('slow');
  });
});

describe('TenantPrismaService', () => {
  it('sets tenant, user and role with set_config(..., true) before running the callback in the same transaction', async () => {
    const calls: { sql: string; values: unknown[] }[] = [];
    const tx = {
      $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push({ sql: strings.join('?'), values });
        return Promise.resolve(1);
      },
    };
    const options: unknown[] = [];
    const prisma = {
      $transaction: (fn: (t: typeof tx) => Promise<unknown>, opts: unknown) => {
        options.push(opts);
        return fn(tx);
      },
    } as unknown as PrismaService;

    const service = new TenantPrismaService(prisma);
    const result = await service.run({ tenantId: 't-1', userId: null, role: 'OWNER' }, (t) => {
      expect(t).toBe(tx);
      expect(calls).toHaveLength(1);
      return Promise.resolve('done');
    });

    expect(result).toBe('done');
    expect(calls[0]?.sql).toContain("set_config('app.tenant_id', ?, true)");
    expect(calls[0]?.sql).toContain("set_config('app.user_id',   ?, true)");
    expect(calls[0]?.sql).toContain("set_config('app.role',      ?, true)");
    expect(calls[0]?.values).toEqual(['t-1', '', 'OWNER']);
    expect(options[0]).toEqual({ timeout: 10_000 });

    await service.run({ tenantId: null, userId: null, role: null }, () => Promise.resolve(), {
      timeoutMs: 5,
      isolationLevel: 'Serializable',
    });
    expect(options[1]).toEqual({ timeout: 5, isolationLevel: 'Serializable' });
  });
});
