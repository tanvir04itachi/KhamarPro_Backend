import { type ErrorCode, httpStatusFor } from '@khamarpro/shared';

/** One entry of `error.details` (APIEndpoint §2), e.g. { field: 'mortality', issue: 'max', limit: 953 }. */
export interface ErrorDetail {
  readonly field?: string;
  readonly issue: string;
  readonly [extra: string]: unknown;
}

/**
 * A business-rule or request error with a catalogue code (CodingStandards §4). The exception filter
 * maps it to the HTTP status and Bangla/English messages from @khamarpro/shared.
 */
export class DomainError extends Error {
  readonly httpStatus: number;

  constructor(
    readonly code: ErrorCode,
    readonly details: readonly ErrorDetail[] = [],
  ) {
    super(code);
    this.name = 'DomainError';
    this.httpStatus = httpStatusFor(code);
  }
}
