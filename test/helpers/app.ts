import { type DynamicModule, type Type } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../../src/app.module';
import { configureHttpApp } from '../../src/bootstrap/http-app';
import { type AppConfig, loadConfigOrExit } from '../../src/config/configuration';
import { HEALTH_CHECKS, type HealthCheck } from '../../src/infrastructure/health/health.service';
import { RedisService } from '../../src/infrastructure/redis/redis.service';

export const TEST_ENV: Readonly<Record<string, string>> = {
  NODE_ENV: 'test',
  APP_ENV: 'test',
  DATABASE_URL: 'postgresql://khamar_app:x@127.0.0.1:1/khamarpro',
  REDIS_URL: 'redis://127.0.0.1:1/0',
  LOG_LEVEL: 'silent',
  EXPOSE_OPENAPI: 'true',
};

export interface TestAppOptions {
  readonly env?: Readonly<Record<string, string>>;
  /** Replaces the database/Redis checks; defaults to all up. */
  readonly healthChecks?: readonly HealthCheck[];
  /** Extra provider overrides, e.g. a FixedClock for CLOCK. */
  readonly overrides?: ReadonlyArray<{ readonly provide: unknown; readonly useValue: unknown }>;
  /** Extra modules, e.g. a test-only controller that exercises the guards. */
  readonly imports?: ReadonlyArray<Type | DynamicModule>;
}

/** Redis stand-in so e2e tests never open sockets. */
const fakeRedis = {
  client: {},
  onModuleInit: (): void => undefined,
  onModuleDestroy: (): Promise<void> => Promise.resolve(),
  ping: (): Promise<void> => Promise.resolve(),
};

/** Builds the real HTTP app (prefix, pipes, filter, envelope, Swagger) for supertest. */
export async function createTestApp(options: TestAppOptions = {}): Promise<{
  app: NestExpressApplication;
  config: AppConfig;
}> {
  const config = loadConfigOrExit({ ...TEST_ENV, ...options.env }, '0.0.0-test');
  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot(config), ...(options.imports ?? [])],
  });
  for (const o of options.overrides ?? []) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder
    .overrideProvider(RedisService)
    .useValue(fakeRedis)
    .overrideProvider(HEALTH_CHECKS)
    .useValue(
      options.healthChecks ?? [
        { name: 'database', check: () => Promise.resolve() },
        { name: 'redis', check: () => Promise.resolve() },
      ],
    )
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureHttpApp(app, config);
  await app.init();
  return { app, config };
}
