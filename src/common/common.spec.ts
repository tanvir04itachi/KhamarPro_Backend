import {
  BadRequestException,
  HttpException,
  Logger,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { IsInt, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

import { DomainError } from '../shared/errors/domain-error';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { Envelope } from './http/envelope';
import { resolveLanguage } from './i18n/language';
import { ResponseEnvelopeInterceptor } from './interceptors/response-envelope.interceptor';
import { createValidationPipe, toErrorDetails } from './pipes/validation.pipe';

interface Captured {
  status?: number;
  body?: {
    error: { code: string; message: string; messageEn: string; details: unknown[]; requestId: unknown };
  };
}

function hostFor(headers: Record<string, string> = {}, id: unknown = 'req_1', headersSent = false) {
  const captured: Captured = {};
  const res = {
    headersSent,
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: NonNullable<Captured['body']>) {
      captured.body = body;
      return this;
    },
  };
  const host = {
    switchToHttp: () => ({ getRequest: () => ({ headers, id }), getResponse: () => res }),
  } as unknown as ArgumentsHost;
  return { host, captured };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  afterEach(() => jest.restoreAllMocks());

  it('maps a DomainError to its status, Bangla message and English message', () => {
    const { host, captured } = hostFor();
    filter.catch(
      new DomainError('POPULATION_EXCEEDED', [{ field: 'mortality', issue: 'max', limit: 953 }]),
      host,
    );
    expect(captured.status).toBe(422);
    expect(captured.body?.error.code).toBe('POPULATION_EXCEEDED');
    expect(captured.body?.error.message).not.toBe(captured.body?.error.messageEn);
    expect(captured.body?.error.details).toEqual([{ field: 'mortality', issue: 'max', limit: 953 }]);
    expect(captured.body?.error.requestId).toBe('req_1');
  });

  it('answers in English when Accept-Language prefers it', () => {
    const { host, captured } = hostFor({ 'accept-language': 'en-US,en;q=0.9,bn;q=0.5' });
    filter.catch(new DomainError('NOT_FOUND'), host);
    expect(captured.body?.error.message).toBe(captured.body?.error.messageEn);
  });

  it('maps framework HTTP errors to catalogue codes', () => {
    const cases: [HttpException, number, string][] = [
      [new NotFoundException(), 404, 'NOT_FOUND'],
      [new BadRequestException('bad json'), 400, 'VALIDATION_FAILED'],
      [new HttpException('x', 429), 429, 'RATE_LIMITED'],
      [new HttpException('x', 418), 418, 'VALIDATION_FAILED'],
      [new HttpException('x', 502), 500, 'INTERNAL_ERROR'],
    ];
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    for (const [error, status, code] of cases) {
      const { host, captured } = hostFor();
      filter.catch(error, host);
      expect([captured.status, captured.body?.error.code]).toEqual([status, code]);
    }
  });

  it('hides unknown errors behind INTERNAL_ERROR without leaking the message', () => {
    const { host, captured } = hostFor({}, null);
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    filter.catch(new Error('relation "secret_table" does not exist'), host);
    expect(captured.status).toBe(500);
    expect(captured.body?.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(captured.body)).not.toContain('secret_table');
    expect(captured.body?.error.requestId).toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the response has already started', () => {
    const { host, captured } = hostFor({}, 'r', true);
    filter.catch(new DomainError('NOT_FOUND'), host);
    expect(captured.status).toBeUndefined();
  });
});

describe('resolveLanguage', () => {
  it.each([
    [undefined, 'bn'],
    ['', 'bn'],
    ['bn', 'bn'],
    ['en', 'en'],
    ['en-GB', 'en'],
    ['fr, en;q=0.4', 'en'],
    ['bn;q=0.9, en;q=0.8', 'bn'],
    ['en;q=0.2, bn;q=0.9', 'bn'],
    ['en;q=abc', 'bn'],
    ['en;q=0, bn;q=0.1', 'bn'],
    [['en'], 'en'],
    ['de', 'bn'],
  ])('%p → %s', (header, lang) => {
    expect(resolveLanguage(header)).toBe(lang);
  });
});

describe('ResponseEnvelopeInterceptor', () => {
  const interceptor = new ResponseEnvelopeInterceptor();
  const httpContext = { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({}) }) } as never;
  const run = (body: unknown, context = httpContext) =>
    lastValueFrom(interceptor.intercept(context, { handle: () => of(body) }));

  it('wraps plain values as { data }', async () => {
    await expect(run({ a: 1 })).resolves.toEqual({ data: { a: 1 } });
    await expect(run(null)).resolves.toEqual({ data: null });
  });

  it('keeps meta and warnings from an Envelope', async () => {
    const meta = { nextCursor: null, limit: 50, total: null };
    await expect(run(new Envelope([1], meta, [{ code: 'LATE_ENTRY', message: 'x' }]))).resolves.toEqual({
      data: [1],
      meta,
      warnings: [{ code: 'LATE_ENTRY', message: 'x' }],
    });
    await expect(run(new Envelope('x', undefined, []))).resolves.toEqual({ data: 'x' });
  });

  it('passes undefined (204) and non-HTTP contexts through', async () => {
    await expect(run(undefined)).resolves.toBeUndefined();
    await expect(run({ a: 1 }, { getType: () => 'rpc' } as never)).resolves.toEqual({ a: 1 });
  });
});

class Line {
  @IsInt()
  @Min(1)
  qty!: number;
}

class Body {
  @IsInt()
  count!: number;

  @ValidateNested()
  @Type(() => Line)
  line!: Line;
}

describe('validation pipe', () => {
  const pipe = createValidationPipe();
  const meta = { type: 'body' as const, metatype: Body };

  it('turns validation errors into 400 VALIDATION_FAILED with field details', async () => {
    const error = await pipe
      .transform({ count: 'x', line: { qty: 0 }, extra: 1 }, meta)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DomainError);
    const details = (error as DomainError).details;
    expect(details).toEqual(
      expect.arrayContaining([
        { field: 'count', issue: 'isInt' },
        { field: 'line.qty', issue: 'min' },
        { field: 'extra', issue: 'whitelistValidation' },
      ]),
    );
  });

  it('passes a valid body through', async () => {
    await expect(pipe.transform({ count: 2, line: { qty: 3 } }, meta)).resolves.toMatchObject({ count: 2 });
  });

  it('flattens nested errors without constraints', () => {
    expect(toErrorDetails([{ property: 'a', children: [] }])).toEqual([]);
  });
});
