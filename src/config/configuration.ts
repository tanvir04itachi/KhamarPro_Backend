import { type AppEnv, type Env, type ProcessRole, validateEnv } from './env.schema';

/** Typed configuration used by the app. Secrets are kept out of anything that gets logged. */
export interface AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly appEnv: AppEnv;
  readonly port: number;
  readonly processRoles: readonly ProcessRole[];
  readonly version: string;
  /** Older Android apps must update (GET /sync/status). */
  readonly minAppVersion: string;
  readonly publicApiUrl: string;
  readonly webAppUrl: string;
  readonly corsOrigins: readonly string[];
  readonly trustProxy: boolean;
  readonly database: { readonly url: string; readonly replicaUrl: string | undefined };
  readonly redisUrl: string;
  readonly pdfRenderer: Env['PDF_RENDERER'];
  readonly logLevel: Env['LOG_LEVEL'];
  readonly exposeOpenApi: boolean;
  readonly env: Env;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function toAppConfig(env: Env, packageVersion: string): AppConfig {
  const sha = env.GIT_SHA;
  return {
    nodeEnv: env.NODE_ENV,
    appEnv: env.APP_ENV,
    port: env.PORT,
    processRoles: env.PROCESS_ROLES,
    version: sha ? `${packageVersion}+${sha.slice(0, 12)}` : packageVersion,
    minAppVersion: env.MIN_APP_VERSION,
    publicApiUrl: env.PUBLIC_API_URL,
    webAppUrl: env.WEB_APP_URL,
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    database: { url: env.DATABASE_URL, replicaUrl: env.DATABASE_REPLICA_URL },
    redisUrl: env.REDIS_URL,
    pdfRenderer: env.PDF_RENDERER,
    logLevel: env.LOG_LEVEL,
    exposeOpenApi: env.EXPOSE_OPENAPI,
    env,
  };
}

/**
 * Loads and validates configuration, or prints every problem and stops the process
 * (EnvironmentAndDeployment §2: "the process exits with a clear message").
 */
export function loadConfigOrExit(
  raw: Readonly<Record<string, string | undefined>>,
  packageVersion: string,
  exit: (code: number) => never = (code) => process.exit(code),
): AppConfig {
  const result = validateEnv(raw);
  if (!result.ok) {
    process.stderr.write(
      `KhamarPro cannot start: invalid environment\n${result.problems.map((p) => `  - ${p}`).join('\n')}\n`,
    );
    return exit(1);
  }
  return toAppConfig(result.env, packageVersion);
}
