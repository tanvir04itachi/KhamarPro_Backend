import { registerDecorator, type ValidationOptions } from 'class-validator';

import { LocalDate } from '../../shared';

/** A business date "YYYY-MM-DD" that exists in the calendar (APIEndpoint §1.2). */
export function IsLocalDate(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'isLocalDate',
      target: target.constructor,
      propertyName: String(propertyName),
      ...(options ? { options } : {}),
      validator: {
        validate: (value: unknown): boolean =>
          typeof value === 'string' && LocalDate.tryParse(value) !== null,
      },
    });
  };
}
