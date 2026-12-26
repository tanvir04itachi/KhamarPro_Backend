/**
 * Framework-free kernel (DetailedFolderArchitecture §4): no NestJS or Prisma imports here.
 * Formulas, Money/LocalDate, enums and error codes come from @khamarpro/shared and are only
 * re-exported, so this repo holds no formula code of its own (B07).
 */
export * from './calculations';
export * from './money';
export { CLOCK, type Clock, SystemClock, FixedClock } from './time/clock';
export { uuid7, isUuid7, uuid7Timestamp } from './ids/uuid7';
export { normalizeBdMobile, isBdMobile } from './mobile/bd-mobile';
export { DomainError, type ErrorDetail } from './errors/domain-error';
export {
  ERROR_CATALOGUE,
  WARNING_CATALOGUE,
  ErrorCode,
  type WarningCode,
  type Language,
  errorMessage,
  warningMessage,
  httpStatusFor,
  isErrorCode,
} from '@khamarpro/shared';
export {
  encodeCursor,
  decodeCursor,
  pageLimit,
  toPage,
  type Page,
  type CursorPosition,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
} from './pagination/cursor';
export type { Brand, TenantId, UserId, FarmId, UnitId, BatchId, DeviceId } from './types/brand';
