import { type ErrorCode } from '../errors/error-codes';

/** The sync protocol as both sides see it (SyncProtocol §3–§6). */
export const SYNC_PROTOCOL_VERSION = 1;
export const SYNC_MAX_OPS = 500;
export const SYNC_MAX_BODY_BYTES = 2 * 1024 * 1024;
export const SYNC_DEFAULT_PAGE = 500;
export const SYNC_MAX_PAGE = 500;
/** A device clock further off than this is reported (SyncProtocol S8). */
export const SYNC_MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

function values<const T extends string>(...names: T[]): { readonly [K in T]: K } {
  return Object.freeze(Object.fromEntries(names.map((n) => [n, n])) as { [K in T]: K });
}

export const SyncOpType = values('INSERT', 'UPSERT', 'UPDATE', 'DELETE', 'ACTION');
export type SyncOpType = keyof typeof SyncOpType;

export const SyncOpStatus = values('APPLIED', 'DUPLICATE', 'MERGED', 'CONFLICT_FLAGGED', 'REJECTED');
export type SyncOpStatus = keyof typeof SyncOpStatus;

export const SyncMergeClass = values('LWW_FIELD', 'APPEND', 'DAILY_MERGE', 'STATE', 'SERVER');
export type SyncMergeClass = keyof typeof SyncMergeClass;

/** Records the sync carries so far, with their merge class. SERVER ones only come down. */
export const SYNC_ENTITIES = Object.freeze({
  farm: 'LWW_FIELD',
  unit: 'LWW_FIELD',
  batch: 'LWW_FIELD',
  batch_kpi: 'SERVER',
  /** One entry of a person for a batch and day. */
  daily_record: 'DAILY_MERGE',
  /** The entries of a batch and day merged; its id is `<batchId>:<recordDate>`. */
  daily_record_day: 'SERVER',
  /** Only goes up; it comes down inside its daily_record. */
  mortality_detail: 'APPEND',
  power_outage: 'LWW_FIELD',
  sample: 'APPEND',
  /** Only added; cancelled online. */
  health_event: 'APPEND',
  /** Made by the server; a device completes, moves or skips it with an ACTION. */
  schedule_task: 'STATE',
  /** Made by the server; a device acknowledges, snoozes, ticks or resolves it with an ACTION. */
  alert: 'STATE',
  supplier: 'LWW_FIELD',
  buyer: 'LWW_FIELD',
  /** Only added; a wrong one is cancelled with an ACTION and written again. */
  sale: 'APPEND',
  payment: 'APPEND',
  expense: 'APPEND',
  inventory_item: 'LWW_FIELD',
  purchase: 'APPEND',
  stock_lot: 'SERVER',
  /** Its id is `<itemId>:<farmId>`. */
  stock_balance: 'SERVER',
  /** Only comes down so far. */
  stock_movement: 'APPEND',
  /** Only added; the decision about it is made online. */
  stock_adjustment: 'APPEND',
  /** What the owner shares with a partner; changed online. */
  consent: 'SERVER',
  /** A dealer and a farm; both hold it. */
  dealer_link: 'SERVER',
  /** The account of the two, the same rows on both sides. Only added; a farm disputes one with an ACTION. */
  dealer_ledger_entry: 'APPEND',
} as const satisfies Record<string, SyncMergeClass>);
export type SyncEntity = keyof typeof SYNC_ENTITIES;

export function isSyncEntity(value: unknown): value is SyncEntity {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SYNC_ENTITIES, value);
}

const RETRYABLE: readonly ErrorCode[] = ['PARENT_MISSING', 'TEMPORARY_UNAVAILABLE', 'RATE_LIMITED'];

/** The device sends a rejected op again by itself; every other code needs the user (SyncProtocol §4.3). */
export function isRetryableRejection(code: ErrorCode): boolean {
  return RETRYABLE.includes(code);
}
