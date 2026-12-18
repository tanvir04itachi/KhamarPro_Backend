import { z } from 'zod';

/**
 * Environment validation (EnvironmentAndDeployment §2). The process refuses to start on missing or
 * invalid values and on unsafe combinations. Every missing or malformed variable is listed at once;
 * the cross-field rules (superRefine) run once those basics are valid.
 */
export const PROCESS_ROLES = ['api', 'worker', 'scheduler'] as const;
export type ProcessRole = (typeof PROCESS_ROLES)[number];

export const APP_ENVS = ['local', 'test', 'prototype', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

const HOSTED_ENVS: readonly AppEnv[] = ['prototype', 'staging', 'production'];

const bool = (defaultValue: boolean) =>
  z
    .enum(['true', 'false'])
    .default(defaultValue ? 'true' : 'false')
    .transform((v) => v === 'true');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v));

const splitCsv = (v: string): string[] =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

const csv = (defaultValue = '') => z.string().default(defaultValue).transform(splitCsv);

const httpUrl = z.string().regex(/^https?:\/\/\S+$/, 'must be an http(s) URL');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    APP_ENV: z.enum(APP_ENVS),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    PROCESS_ROLES: csv('api,worker,scheduler').pipe(
      z.array(z.enum(PROCESS_ROLES)).min(1, 'needs at least one of api, worker, scheduler'),
    ),
    CRON_MODE: z.enum(['in-process', 'external']).default('in-process'),
    CRON_SECRET: optionalString,
    PUBLIC_API_URL: httpUrl.default('http://localhost:3000'),
    WEB_APP_URL: httpUrl.default('http://localhost:3001'),
    CORS_ORIGINS: csv().pipe(z.array(httpUrl)),
    TRUST_PROXY: bool(false),

    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\/\S+$/, 'must be a postgresql:// URL'),
    DATABASE_MIGRATION_URL: optionalString,
    DATABASE_REPLICA_URL: optionalString,
    REDIS_URL: z.string().regex(/^rediss?:\/\/\S+$/, 'must be a redis:// or rediss:// URL'),

    STORAGE_DRIVER: z.enum(['local', 'supabase', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./.storage'),
    SUPABASE_URL: optionalString,
    SUPABASE_SERVICE_ROLE_KEY: optionalString,
    STORAGE_BUCKET_MEDIA: z.string().default('media'),
    STORAGE_BUCKET_EXPORTS: z.string().default('exports'),
    STORAGE_BUCKET_DOWNLOADS: z.string().default('downloads'),

    JWT_PRIVATE_KEY: optionalString,
    JWT_PUBLIC_KEY: optionalString,
    JWT_KID: z.string().default('local'),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

    OTP_MODE: z.enum(['sms', 'tester-codes']).default('sms'),
    OTP_TTL_SEC: z.coerce.number().int().positive().default(300),
    OTP_PEPPER: optionalString,
    OTP_DEV_FIXED: bool(false),
    SMS_PROVIDER: z.enum(['fake', 'log', 'sslwireless', 'alphasms']).default('fake'),
    SMS_ALERTS_ENABLED: bool(false),
    EMAIL_PROVIDER: z.enum(['log']).default('log'),
    FCM_PROJECT_ID: optionalString,
    FCM_SERVICE_ACCOUNT_JSON: optionalString,
    PAYMENTS_MODE: z.enum(['fake', 'sandbox', 'live']).default('fake'),
    WEATHER_PROVIDER: z.enum(['openmeteo', 'fake']).default('openmeteo'),
    PDF_RENDERER: z.enum(['client', 'chromium']).default('client'),

    SENTRY_DSN: optionalString,
    OTEL_ENABLED: bool(false),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    EXPOSE_OPENAPI: bool(true),
    TZ: optionalString,
    GIT_SHA: optionalString,
    RENDER_GIT_COMMIT: optionalString,
  })
  .superRefine((env, ctx) => {
    const problem = (path: string, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    const hosted = HOSTED_ENVS.includes(env.APP_ENV);

    if (env.OTP_DEV_FIXED && env.APP_ENV !== 'local') {
      problem('OTP_DEV_FIXED', 'is only allowed when APP_ENV=local (FreeTierDeployment §6)');
    }
    if (env.TZ !== undefined && env.TZ !== 'UTC') {
      problem('TZ', 'must be UTC on servers; business dates use Asia/Dhaka helpers');
    }
    if (env.STORAGE_DRIVER === 'supabase' && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
      problem('STORAGE_DRIVER', 'supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
    }

    if (hosted) {
      if (env.SMS_PROVIDER === 'fake') problem('SMS_PROVIDER', 'fake is for local and test only');
      if (env.STORAGE_DRIVER === 'local')
        problem('STORAGE_DRIVER', 'local disk is not durable on hosted servers');
      if (!env.CRON_SECRET || env.CRON_SECRET.length < 16)
        problem('CRON_SECRET', 'is required (16+ characters)');
      if (!env.OTP_PEPPER || env.OTP_PEPPER.length < 16)
        problem('OTP_PEPPER', 'is required (16+ characters)');
    }

    if (env.APP_ENV === 'prototype') {
      // Free-tier prototype: no SMS, no live payments, no headless browser (MasterAIContextPrompt).
      if (env.OTP_MODE !== 'tester-codes') problem('OTP_MODE', 'must be tester-codes in the prototype');
      if (env.SMS_PROVIDER !== 'log') problem('SMS_PROVIDER', 'must be log in the prototype (no SMS)');
      if (env.SMS_ALERTS_ENABLED) problem('SMS_ALERTS_ENABLED', 'must be false in the prototype');
      if (env.PAYMENTS_MODE === 'live')
        problem('PAYMENTS_MODE', 'live payments are not allowed in the prototype');
      if (env.PDF_RENDERER === 'chromium')
        problem('PDF_RENDERER', 'chromium does not fit in 512 MB; use client');
    }

    if (env.APP_ENV === 'production') {
      if (env.PAYMENTS_MODE === 'fake')
        problem('PAYMENTS_MODE', 'fake payments are not allowed in production');
      if (env.OTP_MODE === 'tester-codes') problem('OTP_MODE', 'tester codes are prototype only');
      if (env.EXPOSE_OPENAPI) problem('EXPOSE_OPENAPI', 'must be false in production');
    }
  });

export type Env = z.infer<typeof envSchema>;

export type EnvResult =
  { readonly ok: true; readonly env: Env } | { readonly ok: false; readonly problems: string[] };

/** Validates raw environment variables; never throws. */
export function validateEnv(raw: Readonly<Record<string, string | undefined>>): EnvResult {
  const parsed = envSchema.safeParse(raw);
  if (parsed.success) return { ok: true, env: parsed.data };
  const problems = parsed.error.issues.map((issue) => {
    const key = issue.path.join('.') || '(env)';
    return `${key}: ${issue.message}`;
  });
  return { ok: false, problems };
}
