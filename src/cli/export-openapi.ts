import 'reflect-metadata';

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '../app.module';
import { API_PREFIX, buildOpenApiDocument } from '../bootstrap/http-app';
import { loadConfigOrExit } from '../config/configuration';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- same version source as main.ts
const { version } = require('../../package.json') as { version: string };

/**
 * `npm run openapi:export` → ./openapi.json, which web and Android generate their API clients from.
 * Builds the document from the compiled app (Nest needs decorator metadata, which tsx does not emit).
 * It never connects to Postgres or Redis: the app is created but not initialised.
 */
async function exportOpenApi(): Promise<void> {
  const config = loadConfigOrExit(
    {
      APP_ENV: 'local',
      DATABASE_URL: 'postgresql://openapi:openapi@127.0.0.1:1/openapi',
      REDIS_URL: 'redis://127.0.0.1:1/0',
      LOG_LEVEL: 'silent',
      EXPOSE_OPENAPI: 'true',
    },
    version,
  );
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), { logger: false });
  app.setGlobalPrefix(API_PREFIX);
  const document = buildOpenApiDocument(app, config);
  const out = resolve(process.argv[2] ?? 'openapi.json');
  writeFileSync(out, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  await app.close();
  process.stdout.write(
    `OpenAPI ${document.openapi} with ${Object.keys(document.paths).length} paths → ${out}\n`,
  );
}

exportOpenApi().catch((err: unknown) => {
  process.stderr.write(`openapi export failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
