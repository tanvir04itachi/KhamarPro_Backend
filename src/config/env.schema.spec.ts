import { validateEnv } from './env.schema';

const LOCAL = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgresql://khamar_app:x@localhost:5432/khamarpro',
  REDIS_URL: 'redis://localhost:6379/0',
};

const PROTOTYPE = {
  NODE_ENV: 'production',
  APP_ENV: 'prototype',
  DATABASE_URL: 'postgresql://khamar_app.ref:x@pooler.supabase.com:6543/postgres?pgbouncer=true',
  REDIS_URL: 'rediss://red-xyz:6379',
  // Placeholders of the required length (16+); built, not literal, so secret scanners don't flag them.
  CRON_SECRET: 'x'.repeat(20),
  OTP_PEPPER: 'y'.repeat(20),
  OTP_MODE: 'tester-codes',
  SMS_PROVIDER: 'log',
  STORAGE_DRIVER: 'supabase',
  SUPABASE_URL: 'https://ref.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role',
  PAYMENTS_MODE: 'sandbox',
  TRUST_PROXY: 'true',
  TZ: 'UTC',
};

function problemsOf(raw: Record<string, string>): string[] {
  const result = validateEnv(raw);
  return result.ok ? [] : result.problems;
}

describe('validateEnv', () => {
  it('accepts the local defaults and fills documented defaults', () => {
    const result = validateEnv(LOCAL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.PORT).toBe(3000);
    expect(result.env.PROCESS_ROLES).toEqual(['api', 'worker', 'scheduler']);
    expect(result.env.PDF_RENDERER).toBe('client');
    expect(result.env.EXPOSE_OPENAPI).toBe(true);
    expect(result.env.CORS_ORIGINS).toEqual([]);
  });

  it('accepts a correct prototype configuration', () => {
    expect(problemsOf(PROTOTYPE)).toEqual([]);
  });

  it('lists every missing required variable at once', () => {
    const problems = problemsOf({});
    expect(problems.some((p) => p.startsWith('APP_ENV'))).toBe(true);
    expect(problems.some((p) => p.startsWith('DATABASE_URL'))).toBe(true);
    expect(problems.some((p) => p.startsWith('REDIS_URL'))).toBe(true);
  });

  it('parses PROCESS_ROLES and rejects unknown roles', () => {
    const ok = validateEnv({ ...LOCAL, PROCESS_ROLES: ' api , worker ' });
    expect(ok.ok && ok.env.PROCESS_ROLES).toEqual(['api', 'worker']);
    expect(problemsOf({ ...LOCAL, PROCESS_ROLES: 'api,cron' }).join()).toContain('PROCESS_ROLES');
    expect(problemsOf({ ...LOCAL, PROCESS_ROLES: ' , ' }).join()).toContain('PROCESS_ROLES');
  });

  it('refuses OTP_DEV_FIXED outside local', () => {
    expect(problemsOf({ ...LOCAL, OTP_DEV_FIXED: 'true' })).toEqual([]);
    expect(problemsOf({ ...LOCAL, APP_ENV: 'test', OTP_DEV_FIXED: 'true' }).join()).toContain(
      'OTP_DEV_FIXED',
    );
    expect(problemsOf({ ...PROTOTYPE, OTP_DEV_FIXED: 'true' }).join()).toContain('OTP_DEV_FIXED');
  });

  it('refuses a non-UTC server time zone', () => {
    expect(problemsOf({ ...LOCAL, TZ: 'Asia/Dhaka' }).join()).toContain('TZ');
  });

  it.each([
    ['OTP_MODE', 'sms'],
    ['SMS_PROVIDER', 'sslwireless'],
    ['SMS_ALERTS_ENABLED', 'true'],
    ['PAYMENTS_MODE', 'live'],
    ['PDF_RENDERER', 'chromium'],
    ['STORAGE_DRIVER', 'local'],
    ['CRON_SECRET', 'short'],
    ['OTP_PEPPER', ''],
  ])('refuses the forbidden prototype setting %s=%s', (key, value) => {
    expect(problemsOf({ ...PROTOTYPE, [key]: value }).join()).toContain(key);
  });

  it('refuses supabase storage without its URL and key', () => {
    expect(problemsOf({ ...LOCAL, STORAGE_DRIVER: 'supabase' }).join()).toContain('STORAGE_DRIVER');
  });

  it('refuses unsafe production settings', () => {
    const problems = problemsOf({
      ...PROTOTYPE,
      APP_ENV: 'production',
      OTP_MODE: 'tester-codes',
      PAYMENTS_MODE: 'fake',
      EXPOSE_OPENAPI: 'true',
    }).join();
    expect(problems).toContain('OTP_MODE');
    expect(problems).toContain('PAYMENTS_MODE');
    expect(problems).toContain('EXPOSE_OPENAPI');
  });

  it('rejects malformed URLs and booleans', () => {
    const problems = problemsOf({
      ...LOCAL,
      DATABASE_URL: 'mysql://x',
      REDIS_URL: 'localhost:6379',
      TRUST_PROXY: 'yes',
      CORS_ORIGINS: 'http://ok.test,not-a-url',
    }).join();
    expect(problems).toContain('DATABASE_URL');
    expect(problems).toContain('REDIS_URL');
    expect(problems).toContain('TRUST_PROXY');
    expect(problems).toContain('CORS_ORIGINS');
  });
});
