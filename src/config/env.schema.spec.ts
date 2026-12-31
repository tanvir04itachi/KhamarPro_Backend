import { validateEnv } from './env.schema';

const LOCAL = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgresql://khamar_app:x@localhost:5432/khamarpro',
  REDIS_URL: 'redis://localhost:6379/0',
};

const PRODUCTION = {
  NODE_ENV: 'production',
  APP_ENV: 'production',
  DATABASE_URL: 'postgresql://khamar_app:x@db.example.test:5432/khamarpro',
  REDIS_URL: 'rediss://cache.example.test:6379',
  // Placeholders of the required length (16+); built, not literal, so secret scanners don't flag them.
  CRON_SECRET: 'x'.repeat(20),
  OTP_PEPPER: 'y'.repeat(20),
  JWT_PRIVATE_KEY: 'private-pem-placeholder',
  JWT_PUBLIC_KEY: 'public-pem-placeholder',
  SMS_PROVIDER: 'sslwireless',
  PUSH_PROVIDER: 'log',
  STORAGE_DRIVER: 's3',
  PAYMENTS_MODE: 'live',
  EXPOSE_OPENAPI: 'false',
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
    expect(result.env.STORAGE_DRIVER).toBe('local');
    expect(result.env.EXPOSE_OPENAPI).toBe(true);
    expect(result.env.CORS_ORIGINS).toEqual([]);
  });

  it('accepts a correct production configuration', () => {
    expect(problemsOf(PRODUCTION)).toEqual([]);
  });

  it('no longer knows the hosted prototype and staging environments', () => {
    expect(problemsOf({ ...LOCAL, APP_ENV: 'prototype' }).join()).toContain('APP_ENV');
    expect(problemsOf({ ...LOCAL, APP_ENV: 'staging' }).join()).toContain('APP_ENV');
    expect(problemsOf({ ...LOCAL, STORAGE_DRIVER: 'supabase' }).join()).toContain('STORAGE_DRIVER');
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
    expect(problemsOf({ ...PRODUCTION, OTP_DEV_FIXED: 'true' }).join()).toContain('OTP_DEV_FIXED');
  });

  it('PUSH_PROVIDER=fcm needs the project and the key', () => {
    const problems = problemsOf({ ...LOCAL, PUSH_PROVIDER: 'fcm' }).join();
    expect(problems).toContain('FCM_PROJECT_ID');
    expect(problems).toContain('FCM_SERVICE_ACCOUNT_JSON');
    const key = { FCM_PROJECT_ID: 'x', FCM_SERVICE_ACCOUNT_JSON: '{}' };
    expect(problemsOf({ ...LOCAL, PUSH_PROVIDER: 'fcm', ...key })).toEqual([]);
  });

  it('refuses a non-UTC server time zone', () => {
    expect(problemsOf({ ...LOCAL, TZ: 'Asia/Dhaka' }).join()).toContain('TZ');
  });

  it.each([
    ['SMS_PROVIDER', 'fake'],
    ['PUSH_PROVIDER', 'fake'],
    ['STORAGE_DRIVER', 'local'],
    ['CRON_SECRET', 'short'],
    ['OTP_PEPPER', ''],
    ['PAYMENTS_MODE', 'fake'],
    ['EXPOSE_OPENAPI', 'true'],
    ['JWT_PRIVATE_KEY', ''],
    ['JWT_PUBLIC_KEY', ''],
  ])('refuses the unsafe production setting %s=%s', (key, value) => {
    expect(problemsOf({ ...PRODUCTION, [key]: value }).join()).toContain(key);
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
