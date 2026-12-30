import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type Capability,
  isSyncEntity,
  SYNC_MAX_CLOCK_SKEW_MS,
  SYNC_PROTOCOL_VERSION,
  type SyncOpStatus,
  type WarningCode,
} from '@khamarpro/shared';

import {
  AUTH_PORT,
  type AuthPort,
  memberContext,
  type RequestContext,
  toDbContext,
} from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { errorMessage, warningMessage } from '../../../shared';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { changedSince, columnsOf, type RecordVersions } from '../domain/field-merge';
import { seqText } from '../domain/sync-token';
import {
  type Payload,
  type Saved,
  type SyncEditor,
  type SyncEntityHandler,
  type SyncOp,
} from '../domain/sync.types';
import { type PushDto, type PushResponse, SyncOpDto, type SyncResultResponse } from '../dto/sync.dto';
import { type FieldConflict, SyncRepository } from '../repositories/sync.repository';
import { plainRow } from './plain-row';
import { SyncRegistryService } from './sync-registry.service';

/** Reading a record and saving it are two steps; somebody may write in between. */
const EDIT_ATTEMPTS = 5;

interface Outcome {
  readonly status: Exclude<SyncOpStatus, 'REJECTED' | 'DUPLICATE'>;
  readonly serverVersion: number | null;
  readonly changed: boolean;
  readonly warnings: readonly WarningCode[];
  readonly conflicts: readonly FieldConflict[];
}

/** The op was applied by a request that ran at the same time; this one was rolled back. */
class OpAlreadyLogged extends Error {}

const unsupported = (field: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue: 'notSupported' }]);

/**
 * Applies outbox ops in order, each in its own transaction together with its line in the op log, so an op
 * is never applied twice and never half (SyncProtocol §4, FR-SYN-02..05, AC-03).
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly db: TenantPrismaService,
    private readonly repository: SyncRepository,
    private readonly registry: SyncRegistryService,
    @Inject(AUTH_PORT) private readonly auth: AuthPort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async push(caller: RequestContext, dto: PushDto): Promise<PushResponse> {
    if (dto.deviceId.toLowerCase() !== caller.deviceId.toLowerCase()) {
      throw new DomainError('UNAUTHENTICATED', [{ field: 'deviceId', issue: 'deviceMismatch' }]);
    }
    if (dto.protocolVersion !== SYNC_PROTOCOL_VERSION) throw unsupported('protocolVersion');
    const skewMs = Date.parse(dto.clientTime) - this.clock.now().getTime();
    const clientTimeSkew = Math.abs(skewMs) > SYNC_MAX_CLOCK_SKEW_MS;
    if (clientTimeSkew) this.logger.warn({ deviceId: caller.deviceId, skewMs }, 'Device clock is off');

    const tenants = new Map<string, RequestContext | null>();
    const results: SyncResultResponse[] = [];
    for (const raw of dto.ops) results.push(await this.apply(caller, tenants, raw));
    return {
      results,
      serverToken: seqText(await this.repository.lastSeq()),
      serverTime: this.clock.now().toISOString(),
      clientTimeSkew,
    };
  }

  private async apply(
    caller: RequestContext,
    tenants: Map<string, RequestContext | null>,
    raw: unknown,
  ): Promise<SyncResultResponse> {
    const known = {
      opId: textIn(raw, 'opId'),
      ...(textIn(raw, 'id') === null ? {} : { id: textIn(raw, 'id') ?? '' }),
    };
    try {
      const { op, handler } = this.parse(raw);
      const ctx = await this.contextOf(caller, tenants, op.tenantId);
      const { twin, versions } = await this.lookUp(ctx, op, handler);
      return twin ?? (await this.dispatch(ctx, op, handler, versions));
    } catch (error) {
      return { ...known, status: 'REJECTED', error: this.rejection(error, caller, known.opId) };
    }
  }

  private parse(raw: unknown): { readonly op: SyncOp; readonly handler: SyncEntityHandler } {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'op', issue: 'isObject' }]);
    }
    const dto = validateDto(SyncOpDto, raw);
    const handler = isSyncEntity(dto.entity) ? this.registry.handler(dto.entity) : undefined;
    if (!handler) throw unsupported('entity');
    const op: SyncOp = {
      opId: dto.opId.toLowerCase(),
      entity: handler.entity,
      op: dto.op,
      id: dto.id.toLowerCase(),
      tenantId: dto.tenantId.toLowerCase(),
      baseVersion: dto.baseVersion ?? null,
      changedFields: dto.changedFields ?? null,
      payload: dto.payload ?? {},
    };
    return { op, handler };
  }

  /** The device may hold records of several tenants, so each op is checked against its own. */
  private async contextOf(
    caller: RequestContext,
    tenants: Map<string, RequestContext | null>,
    tenantId: string,
  ): Promise<RequestContext> {
    let ctx = tenants.get(tenantId);
    if (ctx === undefined) {
      const { userId, sessionId, deviceId } = caller;
      const principal = { userId, sessionId, deviceId };
      const member = await this.auth.membership(principal, tenantId);
      ctx = member && memberContext(principal, member, caller.lang);
      tenants.set(tenantId, ctx);
    }
    if (!ctx) throw new DomainError('FORBIDDEN_ROLE', [{ field: 'tenantId', issue: 'notAMember' }]);
    return ctx;
  }

  /** The answer of the first time when the op was applied already, else the versions of its record. */
  private async lookUp(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
  ): Promise<{ readonly twin: SyncResultResponse | null; readonly versions: RecordVersions | null }> {
    const { table } = handler;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const logged = await this.repository.loggedOp(tx, op.tenantId, op.opId);
      if (!logged) {
        const versions = table && (await this.repository.versionsOf(tx, table, op.tenantId, op.id));
        return { twin: null, versions };
      }
      if (logged.entity !== op.entity || logged.recordId !== op.id || logged.deviceId !== ctx.deviceId) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'opId', issue: 'taken' }]);
      }
      const { serverVersion } = logged;
      return { twin: { opId: op.opId, status: 'DUPLICATE', id: op.id, serverVersion }, versions: null };
    });
  }

  private async dispatch(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
    versions: RecordVersions | null,
  ): Promise<SyncResultResponse> {
    try {
      if (op.op === 'INSERT' || (op.op === 'UPSERT' && !(versions && handler.edit))) {
        return await this.create(ctx, op, handler, versions !== null);
      }
      if (op.op === 'UPSERT' || op.op === 'UPDATE') return await this.edit(ctx, op, handler, versions);
      if (op.op === 'DELETE') return await this.remove(ctx, op, handler, versions);
      return await this.act(ctx, op, handler, versions);
    } catch (error) {
      if (!(error instanceof OpAlreadyLogged)) throw error;
      // Not in the log of this tenant: another tenant used the id.
      const { twin } = await this.lookUp(ctx, op, handler);
      if (twin) return twin;
      throw new DomainError('VALIDATION_FAILED', [{ field: 'opId', issue: 'taken' }]);
    }
  }

  private async create(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
    existed: boolean,
  ): Promise<SyncResultResponse> {
    const { create } = handler;
    if (!create) throw unsupported('op');
    assertHolds(ctx, create.capability);
    await create.assertParent(ctx, op.payload);
    return this.commit(
      ctx,
      op,
      () => create.save(ctx, op.id, op.payload),
      (saved) => Promise.resolve({ ...reviewOf(handler, saved), changed: !existed, conflicts: [] }),
      { withRow: create.returnsRow, duplicate: existed },
    );
  }

  /** Field by field: the last write wins, and a value of somebody else that it replaces is kept (§6.1). */
  private async edit(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
    seen: RecordVersions | null,
  ): Promise<SyncResultResponse> {
    const { edit, table } = handler;
    if (!edit || !table) throw unsupported('op');
    assertHolds(ctx, edit.capability);
    const { fields, changes } = changesOf(op, edit);
    assertHere(seen);

    for (let attempt = 1; ; attempt += 1) {
      const versions = attempt === 1 ? seen : ((await this.lookUp(ctx, op, handler)).versions ?? seen);
      const before = await edit.read(ctx, op.id);
      if (before.version !== versions.version && attempt < EDIT_ATTEMPTS) continue;
      try {
        return await this.commit(
          ctx,
          op,
          () => edit.write(ctx, op.id, changes, versions.version),
          async (after, tx) => {
            const record = { tenantId: op.tenantId, deviceId: ctx.deviceId, recordId: op.id };
            // Without a version the device never saw an answer to its INSERT, which made version 1.
            const base = op.baseVersion ?? 1;
            const own =
              versions.version > base ? await this.repository.ownVersions(tx, record) : new Set<number>();
            const since = changedSince(versions, base, own);
            const conflicts = fields
              .filter((f) => columnsOf(f, edit.columns).some((c) => since.column(c)))
              .map((field) => ({
                id: uuid7(this.clock.now().getTime()),
                field,
                prevValue: valueOf(before, field),
                newValue: valueOf(after, field),
              }))
              .filter((c) => !sameContent({ v: c.prevValue }, { v: c.newValue }));
            const review = { ...reviewOf(handler, after), changed: after.version !== versions.version };
            if (conflicts.length > 0) {
              const warnings = [...new Set<WarningCode>([...review.warnings, 'CONFLICT_FLAGGED'])];
              return { ...review, status: 'CONFLICT_FLAGGED', warnings, conflicts };
            }
            return { ...review, status: since.byOthers ? 'MERGED' : review.status, conflicts };
          },
          { withRow: false, duplicate: false },
        );
      } catch (error) {
        const stale = error instanceof DomainError && error.code === 'VERSION_CONFLICT';
        if (!stale) throw error;
        if (attempt >= EDIT_ATTEMPTS) throw new DomainError('TEMPORARY_UNAVAILABLE');
      }
    }
  }

  private async remove(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
    seen: RecordVersions | null,
  ): Promise<SyncResultResponse> {
    const { remove } = handler;
    if (!remove) throw unsupported('op');
    assertHolds(ctx, remove.capability);
    assertHere(seen);
    await handler.assertVisible?.(ctx, op.id);
    try {
      return await this.commit(
        ctx,
        op,
        () => remove.save(ctx, op.id),
        () =>
          Promise.resolve({
            status: 'APPLIED',
            serverVersion: null,
            changed: true,
            warnings: [],
            conflicts: [],
          }),
        { withRow: false, duplicate: false },
      );
    } catch (error) {
      if (!(error instanceof DomainError) || error.code !== 'NOT_FOUND') throw error;
      // It was here a moment ago, so somebody else deleted it.
      return { opId: op.opId, status: 'DUPLICATE', id: op.id, serverVersion: null };
    }
  }

  private async act(
    ctx: RequestContext,
    op: SyncOp,
    handler: SyncEntityHandler,
    seen: RecordVersions | null,
  ): Promise<SyncResultResponse> {
    const { action } = handler;
    if (!action) throw unsupported('op');
    assertHolds(ctx, action.capability);
    assertHere(seen);
    await handler.assertVisible?.(ctx, op.id);
    return this.commit(
      ctx,
      op,
      () => action.save(ctx, op.id, op.payload),
      (saved) => Promise.resolve({ ...reviewOf(handler, saved), changed: true, conflicts: [] }),
      { withRow: false, duplicate: false },
    );
  }

  /** Runs one service write; its transaction also gets the op log and the replaced values. */
  private async commit<T extends Saved | void>(
    ctx: RequestContext,
    op: SyncOp,
    write: () => Promise<T>,
    judge: (saved: T, tx: TxClient) => Promise<Outcome>,
    answer: { readonly withRow: boolean; readonly duplicate: boolean },
  ): Promise<SyncResultResponse> {
    const { opId, entity, tenantId, id: recordId } = op;
    const createdAt = this.clock.now();
    let outcome: Outcome | undefined;
    const saved = await this.db.withCommitHook(async (tx, result) => {
      outcome = await judge(result as T, tx);
      const { status, serverVersion, changed } = outcome;
      const record = { tenantId, entity, recordId, deviceId: ctx.deviceId, createdAt };
      if (!(await this.repository.logOp(tx, { ...record, opId, status, serverVersion, changed }))) {
        throw new OpAlreadyLogged();
      }
      await this.repository.addConflicts(tx, record, outcome.conflicts);
    }, write);
    if (!outcome) throw new Error(`The ${entity} handler saved nothing`);
    const status = answer.duplicate ? 'DUPLICATE' : outcome.status;
    const withRow = saved && (answer.withRow || status === 'MERGED' || status === 'CONFLICT_FLAGGED');
    return {
      opId,
      status,
      id: recordId,
      serverVersion: outcome.serverVersion,
      warnings: outcome.warnings.map((code) => ({ code, message: warningMessage(code, ctx.lang) })),
      ...(withRow ? { serverRow: plainRow(ctx, saved) } : {}),
    };
  }

  /** An unexpected failure keeps the record on the device, which tries again later. */
  private rejection(
    error: unknown,
    caller: RequestContext,
    opId: string | null,
  ): NonNullable<SyncResultResponse['error']> {
    const known = error instanceof DomainError ? error : new DomainError('TEMPORARY_UNAVAILABLE');
    if (known !== error) this.logger.error({ err: error, opId }, 'Sync op failed');
    return { code: known.code, message: errorMessage(known.code, caller.lang), details: known.details };
  }
}

/** An op on a record that never arrived: its INSERT may have been refused for now, so both are tried again. */
function assertHere(versions: RecordVersions | null): asserts versions is RecordVersions {
  if (!versions) throw new DomainError('PARENT_MISSING', [{ field: 'id', issue: 'notFound' }]);
}

function assertHolds(ctx: RequestContext, capability: Capability): void {
  if (!ctx.capabilities.has(capability)) {
    throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'capability', capability }]);
  }
}

function reviewOf(handler: SyncEntityHandler, saved: Saved): Omit<Outcome, 'conflicts' | 'changed'> {
  const { status, warnings } = handler.review?.(saved) ?? { status: 'APPLIED', warnings: [] };
  return { status, warnings, serverVersion: saved.version };
}

/** The fields of an edit: `changedFields`, or everything in the payload that can change. */
function changesOf(
  op: SyncOp,
  edit: SyncEditor,
): { readonly fields: readonly string[]; readonly changes: Payload } {
  const skipped = [...edit.fixed, ...edit.remarks];
  const fields = op.changedFields
    ? [...new Set(op.changedFields)].filter((f) => !edit.remarks.includes(f))
    : Object.keys(op.payload).filter((f) => !skipped.includes(f));
  if (fields.length === 0) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'changedFields', issue: 'empty' }]);
  }
  const missing = fields.filter((f) => !Object.prototype.hasOwnProperty.call(op.payload, f));
  if (missing.length > 0) {
    throw new DomainError(
      'VALIDATION_FAILED',
      missing.map((field) => ({ field, issue: 'missing' })),
    );
  }
  const sent = [...fields, ...edit.remarks.filter((f) => op.payload[f] !== undefined)];
  return { fields, changes: Object.fromEntries(sent.map((f) => [f, op.payload[f]])) };
}

const valueOf = (saved: Saved, field: string): unknown =>
  (saved as unknown as Readonly<Record<string, unknown>>)[field] ?? null;

function textIn(raw: unknown, key: string): string | null {
  const value: unknown =
    raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && value.length <= 60 ? value : null;
}
