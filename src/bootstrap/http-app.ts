import { type IncomingMessage } from 'node:http';

import { type INestApplication, RequestMethod } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { SYNC_MAX_BODY_BYTES } from '@khamarpro/shared';
import { Logger } from 'nestjs-pino';

import { CHUNK_BYTES } from '../modules/media';
import { createValidationPipe } from '../common/pipes/validation.pipe';
import { type AppConfig } from '../config/configuration';

export const API_PREFIX = 'api/v1';

/** Builds the OpenAPI 3 document that web and Android generate their clients from. */
export function buildOpenApiDocument(app: INestApplication, config: AppConfig): OpenAPIObject {
  const doc = new DocumentBuilder()
    .setTitle('KhamarPro API')
    .setDescription(
      'See docs/APIEndpoint.md. Envelope { data, meta?, warnings? }; errors { error: { code, … } }.',
    )
    .setVersion(config.version)
    .addBearerAuth()
    .addGlobalParameters(
      {
        name: 'Accept-Language',
        in: 'header',
        required: false,
        schema: { type: 'string', enum: ['bn', 'en'] },
      },
      { name: 'X-Request-Id', in: 'header', required: false, schema: { type: 'string' } },
    )
    .build();
  return SwaggerModule.createDocument(app, doc);
}

function isPushBody(req: IncomingMessage): boolean {
  const path = req.url?.split('?')[0];
  return (
    path === `/${API_PREFIX}/sync/push` && /^application\/json\b/i.test(req.headers['content-type'] ?? '')
  );
}

/** Applies the HTTP conventions of APIEndpoint §1 to an app created from AppModule. */
export function configureHttpApp(app: NestExpressApplication, config: AppConfig): void {
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX, { exclude: [{ path: 'docs', method: RequestMethod.GET }] });
  app.useGlobalPipes(createValidationPipe());
  // Chunks of an upload (APIEndpoint §27); every other route takes JSON.
  app.useBodyParser('raw', { type: 'application/octet-stream', limit: CHUNK_BYTES });
  // The outbox of a phone (APIEndpoint §26); every other route keeps the default limit of 100 KB.
  app.useBodyParser('json', { type: isPushBody, limit: SYNC_MAX_BODY_BYTES });
  app.useBodyParser('json');
  app.disable('x-powered-by');
  // Behind a reverse proxy (none while the project runs locally): read the client IP from X-Forwarded-For.
  if (config.trustProxy) app.set('trust proxy', 1);
  if (config.corsOrigins.length > 0) {
    app.enableCors({ origin: [...config.corsOrigins], credentials: false, exposedHeaders: ['X-Request-Id'] });
  }
  if (config.exposeOpenApi) {
    SwaggerModule.setup('docs', app, () => buildOpenApiDocument(app, config), {
      jsonDocumentUrl: `${API_PREFIX}/openapi.json`,
    });
  }
  app.enableShutdownHooks();
}
