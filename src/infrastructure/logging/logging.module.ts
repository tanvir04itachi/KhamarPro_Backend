import { type DynamicModule, Module, RequestMethod } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';

import { type AppConfig } from '../../config/configuration';
import { censor, REDACT_PATHS, redactUrl } from './redaction';
import { requestIdFor } from './request-id';

/** JSON logs with request ID and PII redaction (KhamarProBackendArchitecture §3, CodingStandards §7). */
@Module({})
export class LoggingModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: LoggingModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            base: { env: config.appEnv, version: config.version },
            genReqId: requestIdFor,
            redact: { paths: [...REDACT_PATHS], censor },
            // The health check is pinged every 5 minutes; logging each one is noise.
            autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/v1/health') },
            serializers: {
              req: (req: { id: unknown; method: unknown; url: unknown }) => ({
                id: req.id,
                method: req.method,
                url: redactUrl(req.url),
              }),
            },
          },
          // Express 5 path syntax (NestJS 11): '{*path}' instead of '*'.
          forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
        }),
      ],
    };
  }
}
