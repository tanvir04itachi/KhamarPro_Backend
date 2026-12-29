import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { type ErrorCode, errorMessage } from '@khamarpro/shared';
import { type Request, type Response } from 'express';

import { DomainError, type ErrorDetail } from '../../shared/errors/domain-error';
import { resolveLanguage } from '../i18n/language';

interface Classified {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: readonly ErrorDetail[];
}

const STATUS_TO_CODE: Readonly<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_FAILED',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN_ROLE',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'NOT_FOUND',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'VALIDATION_FAILED',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'VALIDATION_FAILED',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.NOT_IMPLEMENTED]: 'NOT_IMPLEMENTED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

/** Converts a framework HttpException (route not found, bad JSON …) into a catalogue code. */
function classifyHttp(exception: HttpException): Classified {
  const status = exception.getStatus();
  const code = STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED');
  return { code, status: code === 'INTERNAL_ERROR' ? 500 : status, details: [] };
}

/** The 4xx status of an error from the Express body parser (http-errors), e.g. a body over the limit. */
function bodyParserStatus(exception: unknown): number | null {
  if (!(exception instanceof Error) || !('expose' in exception) || !('status' in exception)) return null;
  const { expose, status } = exception;
  return expose === true && typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}

/**
 * Every error leaves the API as { error: { code, message, messageEn, details, requestId } }
 * (APIEndpoint §2). No stack traces, SQL or provider responses reach the client (CodingStandards §4).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();

    let classified: Classified;
    const parserStatus = bodyParserStatus(exception);
    if (exception instanceof DomainError) {
      classified = { code: exception.code, status: exception.httpStatus, details: exception.details };
    } else if (exception instanceof HttpException) {
      classified = classifyHttp(exception);
    } else if (parserStatus !== null) {
      classified = classifyHttp(new HttpException('', parserStatus));
    } else {
      classified = { code: 'INTERNAL_ERROR', status: 500, details: [] };
    }

    if (exception instanceof DomainError) {
      // Expected outcomes (e.g. 503 from /health while the database is paused): no stack trace.
      if (classified.status >= 500) {
        this.logger.warn({ code: classified.code, details: classified.details }, 'Request failed');
      }
    } else if (classified.status >= 500) {
      this.logger.error(
        { err: exception, code: classified.code },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
    }

    if (res.headersSent) return;
    const lang = resolveLanguage(req.headers['accept-language']);
    res.status(classified.status).json({
      error: {
        code: classified.code,
        message: errorMessage(classified.code, lang),
        messageEn: errorMessage(classified.code, 'en'),
        details: classified.details,
        requestId: typeof req.id === 'string' ? req.id : null,
      },
    });
  }
}
