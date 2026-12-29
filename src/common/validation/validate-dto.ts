import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { DomainError } from '../../shared/errors/domain-error';
import { toErrorDetails } from '../pipes/validation.pipe';

/** The checks of the global ValidationPipe for an object inside a body, such as the payload of a sync op. */
export function validateDto<T extends object>(cls: new () => T, value: object): T {
  const dto = plainToInstance(cls, value);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length > 0) throw new DomainError('VALIDATION_FAILED', toErrorDetails(errors));
  return dto;
}
