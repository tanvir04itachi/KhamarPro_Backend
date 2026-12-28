import { ValidateIf } from 'class-validator';

/**
 * The field may be left out but not sent as null. class-validator's @IsOptional() also skips every
 * check for null, which would let `{ "name": null }` reach a NOT NULL column.
 */
export const IsOptionalNotNull = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);
