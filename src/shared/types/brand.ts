/** Branded ID types (CodingStandards §1): a BatchId cannot be passed where a FarmId is expected. */
declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type TenantId = Brand<string, 'TenantId'>;
export type UserId = Brand<string, 'UserId'>;
export type FarmId = Brand<string, 'FarmId'>;
export type UnitId = Brand<string, 'UnitId'>;
export type BatchId = Brand<string, 'BatchId'>;
export type DeviceId = Brand<string, 'DeviceId'>;
