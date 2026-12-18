import { ValidationPipe, type ValidationError } from '@nestjs/common';

import { DomainError, type ErrorDetail } from '../../shared/errors/domain-error';

/** Flattens class-validator errors into APIEndpoint §2 details: { field, issue }. */
export function toErrorDetails(errors: readonly ValidationError[], parent = ''): ErrorDetail[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = Object.keys(e.constraints ?? {}).map((issue) => ({ field, issue }));
    return [...own, ...toErrorDetails(e.children ?? [], field)];
  });
}

/** Global DTO validation: strip and reject unknown fields, transform types, 400 VALIDATION_FAILED. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new DomainError('VALIDATION_FAILED', toErrorDetails(errors)),
  });
}
