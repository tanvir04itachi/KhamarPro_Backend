import { registerDecorator, type ValidationOptions } from 'class-validator';

import { toDecimal } from '../../shared';

export interface DecimalStringRule {
  /** Most decimal places allowed. */
  readonly scale: number;
  readonly min?: string;
  readonly max?: string;
  /** The value must be above `min`, not equal to it. */
  readonly exclusiveMin?: boolean;
}

export function isDecimalString(value: unknown, rule: DecimalStringRule): boolean {
  if (typeof value !== 'string' || !/^-?\d{1,20}(\.\d+)?$/.test(value)) return false;
  if ((value.split('.')[1]?.length ?? 0) > rule.scale) return false;
  const d = toDecimal(value);
  if (rule.min !== undefined && (rule.exclusiveMin ? d.lte(rule.min) : d.lt(rule.min))) return false;
  return rule.max === undefined || d.lte(rule.max);
}

/** A decimal string such as "1200.5" (APIEndpoint §1.2); a JSON number fails with `isDecimalString`. */
export function IsDecimalString(rule: DecimalStringRule, options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'isDecimalString',
      target: target.constructor,
      propertyName: String(propertyName),
      ...(options ? { options } : {}),
      validator: { validate: (value: unknown): boolean => isDecimalString(value, rule) },
    });
  };
}
