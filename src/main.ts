import 'reflect-metadata';

import { type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { configureHttpApp } from './bootstrap/http-app';
import { loadDotEnvForLocal } from './bootstrap/load-dotenv';
import { loadConfigOrExit } from './config/configuration';
import { startScheduler } from './scheduler';
import { startWorker } from './worker';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- read the version without bundling package.json into dist
const { version } = require('../package.json') as { version: string };

/**
 * One codebase, three roles (KhamarProBackendArchitecture §1). PROCESS_ROLES picks which run in this
 * process: all three in the free-tier prototype, separate services at launch, with no code change.
 */
async function bootstrap(): Promise<void> {
  loadDotEnvForLocal();
  const config = loadConfigOrExit(process.env, version);
  const roles = new Set(config.processRoles);

  let app: INestApplicationContext;
  if (roles.has('api')) {
    const http = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
      bufferLogs: true,
    });
    configureHttpApp(http, config);
    await http.listen(config.port, '0.0.0.0');
    app = http;
  } else {
    app = await NestFactory.createApplicationContext(AppModule.forRoot(config), { bufferLogs: true });
    app.useLogger(app.get(Logger));
    app.enableShutdownHooks();
  }

  if (roles.has('worker')) await startWorker(app);
  if (roles.has('scheduler')) await startScheduler(app);

  app.get(Logger).log(
    {
      roles: [...roles],
      env: config.appEnv,
      version: config.version,
      port: roles.has('api') ? config.port : null,
    },
    'KhamarPro started',
  );
}

bootstrap().catch((err: unknown) => {
  process.stderr.write(
    `KhamarPro failed to start: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
  );
  process.exit(1);
});
