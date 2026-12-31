import { Injectable } from '@nestjs/common';
import { type AlertResolution, type AlertStatus, type AlertType, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type BatchScope, NOTHING } from '../../batches';
import { type AdviceItem } from '../../catalog';
import { type FeedRange, inFeedRange } from '../../sync';

/** One thing to do, and who did it. */
export interface ChecklistItem extends AdviceItem {
  readonly done: boolean;
  readonly doneBy: string | null;
  readonly doneAt: string | null;
}

const WITH_PLACE = {
  farm: { select: { name: true } },
  batch: { select: { unitId: true, code: true, name: true, unit: { select: { name: true } } } },
} satisfies Prisma.AlertInclude;

// The JSON columns are written by this module only.
const toRow = ({ params, threshold, checklist, suggestions, ...a }: AlertRecord) => ({
  ...a,
  params: params as Readonly<Record<string, unknown>>,
  threshold: threshold as { readonly level: string; readonly params: Readonly<Record<string, unknown>> },
  checklist: checklist as unknown as ChecklistItem[],
  suggestions: suggestions as unknown as AdviceItem[],
});
type AlertRecord = Prisma.AlertGetPayload<{ include: typeof WITH_PLACE }>;
export type AlertRow = ReturnType<typeof toRow>;

export interface NewAlert {
  readonly id: string;
  readonly tenantId: string;
  readonly farmId: string;
  readonly batchId: string | null;
  readonly type: AlertType;
  readonly severity: AlertRow['severity'];
  readonly dedupeKey: string;
  readonly occasion: string | null;
  readonly params: AlertRow['params'];
  readonly threshold: AlertRow['threshold'];
  readonly checklist: readonly ChecklistItem[];
  readonly suggestions: readonly AdviceItem[];
  readonly now: Date;
}

export interface InboxFilter {
  readonly tenantId: string;
  readonly types: readonly AlertType[];
  readonly scope: BatchScope;
  readonly batchId: string | undefined;
  readonly severity: AlertRow['severity'] | undefined;
  /** Undefined: everything that is not resolved. */
  readonly status: AlertStatus | undefined;
  readonly now: Date;
}

const json = (value: object): Prisma.InputJsonValue => value;
const CLOSED_LOOKBACK = 20;
const TENANT_OPEN = ['ACTIVE', 'DELETION_PENDING'];

/** What a member may see: alerts of their units, and those of a farm as a whole. */
export function visible(scope: BatchScope, types: readonly AlertType[]): Prisma.AlertWhereInput {
  if (scope?.length === 0) return NOTHING;
  return {
    AND: [
      { type: { in: [...types] }, farm: { deletedAt: null } },
      { OR: [{ batchId: null }, { batch: { deletedAt: null } }] },
      scope === null
        ? {}
        : {
            OR: scope.map((s) => ({
              farmId: s.farmId,
              ...(s.units ? { OR: [{ batchId: null }, { batch: { unitId: { in: [...s.units] } } }] } : {}),
            })),
          },
    ],
  };
}

function withStatus(status: AlertStatus | undefined, now: Date): Prisma.AlertWhereInput {
  switch (status) {
    case undefined:
      return { status: { not: 'RESOLVED' } };
    case 'OPEN':
      return { OR: [{ status }, { status: 'SNOOZED', snoozedUntil: { lte: now } }] };
    case 'SNOOZED':
      return { status, snoozedUntil: { gt: now } };
    default:
      return { status };
  }
}

/** Keyset condition for `ORDER BY created_at DESC, id DESC`. The cursor is client input. */
function olderThan(after: CursorPosition): Prisma.AlertWhereInput {
  const createdAt = new Date(after.key);
  if (Number.isNaN(createdAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: after.id } }] };
}

/** alert access. Runs in the caller's RLS context. */
@Injectable()
export class AlertsRepository {
  /** One check at a time for a batch or farm; the lock ends with the transaction. */
  async lockSubject(db: TxClient, subjectId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alert:${subjectId}`}, 0))`;
  }

  /** Locks the unresolved alerts of a batch, or of a farm as a whole, against the people working on them. */
  async lockOpen(
    db: TxClient,
    tenantId: string,
    subject: { readonly farmId: string; readonly batchId: string | null },
  ): Promise<AlertRow[]> {
    const { farmId, batchId } = subject;
    await db.$queryRaw`
      SELECT 1 FROM alert
       WHERE tenant_id = ${tenantId}::uuid AND farm_id = ${farmId}::uuid
         AND batch_id IS NOT DISTINCT FROM ${batchId}::uuid AND status <> 'RESOLVED'
       ORDER BY id FOR UPDATE`;
    const rows = await db.alert.findMany({
      where: { tenantId, farmId, batchId, status: { not: 'RESOLVED' } },
      include: WITH_PLACE,
    });
    return rows.map(toRow);
  }

  /** What people have closed under a key, latest first. */
  async closedByPeople(
    db: TxClient,
    tenantId: string,
    dedupeKey: string,
  ): Promise<{ readonly occasion: string | null; readonly resolvedAt: Date | null }[]> {
    return db.alert.findMany({
      where: { tenantId, dedupeKey, resolution: 'PERSON' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: CLOSED_LOOKBACK,
      select: { occasion: true, resolvedAt: true },
    });
  }

  async create(db: TxClient, alert: NewAlert): Promise<void> {
    const { now, params, threshold, checklist, suggestions, ...row } = alert;
    await db.alert.create({
      data: {
        ...row,
        params: json(params),
        threshold: json(threshold),
        checklist: json(checklist),
        suggestions: json(suggestions),
        firstSeenAt: now,
        createdAt: now,
      },
    });
  }

  /** Newer figures for an alert that is there already. */
  async refresh(
    db: TxClient,
    id: string,
    now: Pick<NewAlert, 'occasion' | 'params' | 'threshold' | 'severity'>,
  ): Promise<void> {
    const { occasion, severity, params, threshold } = now;
    await db.alert.update({
      where: { id },
      data: { occasion, severity, params: json(params), threshold: json(threshold) },
    });
  }

  /** The engine closes it. */
  async end(
    db: TxClient,
    id: string,
    resolution: Exclude<AlertResolution, 'PERSON'>,
    resolvedAt: Date,
  ): Promise<void> {
    await db.alert.update({ where: { id }, data: { status: 'RESOLVED', resolution, resolvedAt } });
  }

  async find(
    db: TxClient,
    tenantId: string,
    id: string,
    who: { readonly scope: BatchScope; readonly types: readonly AlertType[] },
  ): Promise<AlertRow | null> {
    const row = await db.alert.findFirst({
      where: { tenantId, id, ...visible(who.scope, who.types) },
      include: WITH_PLACE,
    });
    return row && toRow(row);
  }

  /** For work that no member starts. */
  async byId(db: TxClient, tenantId: string, id: string): Promise<AlertRow | null> {
    const row = await db.alert.findFirst({
      where: {
        tenantId,
        id,
        farm: { deletedAt: null },
        OR: [{ batchId: null }, { batch: { deletedAt: null } }],
      },
      include: WITH_PLACE,
    });
    return row && toRow(row);
  }

  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM alert WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  /** What a person did with it. */
  async update(db: TxClient, id: string, data: Prisma.AlertUncheckedUpdateInput): Promise<AlertRow> {
    return toRow(await db.alert.update({ where: { id }, data, include: WITH_PLACE }));
  }

  /** Newest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: InboxFilter,
    limit: number,
    after: CursorPosition | null,
  ): Promise<AlertRow[]> {
    const { tenantId, types, scope, batchId, severity, status, now } = filter;
    const rows = await db.alert.findMany({
      where: {
        AND: [
          { tenantId, ...(batchId ? { batchId } : {}), ...(severity ? { severity } : {}) },
          visible(scope, types),
          withStatus(status, now),
          after ? olderThan(after) : {},
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_PLACE,
    });
    return rows.map(toRow);
  }

  /** For the devices: what is not resolved, and what was resolved since `resolvedSince`. */
  async changes(
    db: TxClient,
    range: FeedRange,
    who: { readonly scope: BatchScope; readonly types: readonly AlertType[] },
    resolvedSince: Date,
  ): Promise<AlertRow[]> {
    const rows = await db.alert.findMany({
      where: {
        AND: [
          inFeedRange(range),
          visible(who.scope, who.types),
          { OR: [{ resolvedAt: null }, { resolvedAt: { gte: resolvedSince } }] },
        ],
      },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_PLACE,
    });
    return rows.map(toRow);
  }

  /** As SYSTEM: the tenants whose alerts are checked, after `afterId`. */
  async tenantIds(db: TxClient, afterId: string, limit: number): Promise<string[]> {
    const rows = await db.tenant.findMany({
      where: { id: { gt: afterId }, status: { in: TENANT_OPEN } },
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((t) => t.id);
  }
}
