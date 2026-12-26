import { Transform } from 'class-transformer';
import { registerDecorator, type ValidationOptions } from 'class-validator';

import { isBdMobile, normalizeBdMobile } from '../../shared/mobile/bd-mobile';

/**
 * A Bangladesh mobile number (CodingStandards §5). Local forms such as "01712345678" are normalised to
 * E.164 before validation; anything else fails with the issue `isBdMobile`.
 */
export function IsBdMobile(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? (normalizeBdMobile(value) ?? value) : value,
    )(target, propertyName);
    registerDecorator({
      name: 'isBdMobile',
      target: target.constructor,
      propertyName: String(propertyName),
      ...(options ? { options } : {}),
      validator: { validate: (value: unknown): boolean => isBdMobile(value) },
    });
  };
}
