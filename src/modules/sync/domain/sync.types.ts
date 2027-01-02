import {
  type Capability,
  type SyncEntity,
  type SyncOpStatus,
  type SyncOpType,
  type WarningCode,
} from '@khamarpro/shared';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';

export type Payload = Readonly<Record<string, unknown>>;

/** One checked outbox op (SyncProtocol §4.1). Ids are lower case. */
export interface SyncOp {
  readonly opId: string;
  readonly entity: SyncEntity;
  readonly op: SyncOpType;
  readonly id: string;
  readonly tenantId: string;
  readonly baseVersion: number | null;
  readonly changedFields: readonly string[] | null;
  readonly payload: Payload;
}

/** Tables with a version. Those that are edited through the sync have track_fields too. */
export type TrackedTable =
  | 'farm'
  | 'unit'
  | 'batch'
  | 'daily_record_entry'
  | 'power_outage'
  | 'supplier'
  | 'inventory_item'
  | 'sample'
  | 'purchase'
  | 'stock_adjustment'
  | 'health_event'
  | 'schedule_task'
  | 'alert'
  | 'buyer'
  | 'sale'
  | 'payment'
  | 'expense'
  | 'dealer_ledger_entry';

/** What every saved record has, whether the service returns a row or a view. */
export interface Saved {
  readonly version: number;
}

/** What the module of an entity has to say about a saved record. */
export interface SaveReview {
  readonly status: Extract<SyncOpStatus, 'APPLIED' | 'MERGED'>;
  readonly warnings: readonly WarningCode[];
}

export interface SyncEditor {
  readonly capability: Capability;
  /** The record as the member sees it. Throws NOT_FOUND when they may not see it. */
  read(ctx: RequestContext, id: string): Promise<Saved>;
  /** Saves against exactly this version, in one transaction. */
  write(ctx: RequestContext, id: string, changes: Payload, version: number): Promise<Saved>;
  /** Payload fields that belong to the creation only; an edit without `changedFields` skips them. */
  readonly fixed: readonly string[];
  /** Fields that explain an edit, such as `reason`; passed on, never merged. */
  readonly remarks: readonly string[];
  /** Columns behind a field whose name does not say it; '*' is any change of the record. */
  readonly columns?: Readonly<Record<string, readonly string[]>>;
}

/**
 * How one entity is written through the sync. The module that owns the entity registers it, and its
 * methods call the services REST uses, so both ways follow the same rules. `create`, `write`, `run` and
 * `remove` make exactly one transaction, which the op log joins.
 */
export interface SyncEntityHandler {
  readonly entity: SyncEntity;
  /** Tells whether a record is there already; null: its table has no version. */
  readonly table: TrackedTable | null;
  readonly create?: {
    readonly capability: Capability;
    /** Throws PARENT_MISSING when what the record belongs to has not arrived. */
    assertParent(ctx: RequestContext, payload: Payload): Promise<void>;
    save(ctx: RequestContext, id: string, payload: Payload): Promise<Saved>;
    /** The server adds fields the device needs, such as the code of a batch. */
    readonly returnsRow: boolean;
  };
  readonly edit?: SyncEditor;
  /** Before `remove` and `action`: throws when the member may not see the record. */
  assertVisible?(ctx: RequestContext, id: string): Promise<void>;
  readonly remove?: {
    readonly capability: Capability;
    save(ctx: RequestContext, id: string): Promise<void>;
  };
  readonly action?: {
    readonly capability: Capability;
    save(ctx: RequestContext, id: string, payload: Payload): Promise<Saved>;
  };
  review?(saved: Saved): SaveReview;
}

/** Rows with `after < seq <= upTo`, in seq order, at most `limit`. */
export interface FeedRange {
  readonly tenantId: string;
  readonly after: bigint;
  readonly upTo: bigint;
  readonly limit: number;
}

export interface FeedChange {
  readonly id: string;
  readonly seq: bigint;
  readonly version: number;
  /** Null: deleted. */
  readonly row: object | null;
}

/** How one entity comes down to the devices. */
export interface SyncFeed {
  readonly entity: SyncEntity;
  readonly capability: Capability;
  /** Only rows the member may see. Money is removed afterwards. */
  changes(tx: TxClient, ctx: RequestContext, range: FeedRange): Promise<readonly FeedChange[]>;
}
