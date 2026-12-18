import { type WarningCode } from '@khamarpro/shared';

/** A non-blocking warning returned beside `data` (APIEndpoint §2). */
export interface ApiWarning {
  readonly code: WarningCode;
  readonly message: string;
}

/** List metadata (APIEndpoint §1.3). `total` is only computed for ?withTotal=true. */
export interface ListMeta {
  readonly nextCursor: string | null;
  readonly limit: number;
  readonly total: number | null;
}

/**
 * A response that already carries its own envelope pieces. Controllers return it when they need
 * `meta` or `warnings`; any other return value is wrapped as `{ data }`.
 */
export class Envelope<T> {
  constructor(
    readonly data: T,
    readonly meta?: ListMeta,
    readonly warnings?: readonly ApiWarning[],
  ) {}

  toJSON(): { data: T; meta?: ListMeta; warnings?: readonly ApiWarning[] } {
    return {
      data: this.data,
      ...(this.meta ? { meta: this.meta } : {}),
      ...(this.warnings && this.warnings.length > 0 ? { warnings: this.warnings } : {}),
    };
  }
}
