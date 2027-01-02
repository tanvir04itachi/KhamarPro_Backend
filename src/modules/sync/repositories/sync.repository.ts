import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type SyncEntity } from '@khamarpro/shared';

import { PrismaService, type TxClient } from '../../../infrastructure/prisma';
import { type RecordVersions } from '../domain/field-merge';
import { type TrackedTable } from '../domain/sync.types';

export interface LoggedOp {
  readonly opId: string;
  readonly tenantId: string;
  readonly deviceId: string;
  readonly entity: string;
  readonly recordId: string;
  readonly status: 'APPLIED' | 'MERGED' | 'CONFLICT_FLAGGED';
  readonly serverVersion: number | null;
  /** The op changed the record, so `serverVersion` is a version of this device. */
  readonly changed: boolean;
  readonly createdAt: Date;
}

export interface FieldConflict {
  readonly id: string;
  readonly field: string;
  readonly prevValue: unknown;
  readonly newValue: unknown;
}

/** The lock class of trg_sync_bump (migration 20261229120000_sync). */
const FEED_LOCK = 1801;

const json = (value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull =>
  value === null || value === undefined ? Prisma.DbNull : value;

/** Op log, conflict log and the numbers of the change feed. */
const TWO_PARTY: readonly TrackedTable[] = ['dealer_ledger_entry'];

/** The rows of a tenant; those of an account belong to two. */
const ownedBy = (table: TrackedTable, tenantId: string): Prisma.Sql =>
  TWO_PARTY.includes(table)
    ? Prisma.sql`${tenantId}::uuid IN (dealer_tenant_id, farmer_tenant_id)`
    : Prisma.sql`tenant_id = ${tenantId}::uuid`;

@Injectable()
export class SyncRepository {
  constructor(private readonly prisma: PrismaService) {}

  async loggedOp(
    db: TxClient,
    tenantId: string,
    opId: string,
  ): Promise<Omit<LoggedOp, 'createdAt' | 'changed'> | null> {
    const o = await db.syncOpLog.findFirst({ where: { tenantId, opId } });
    if (!o) return null;
    const { serverVersion } = o.result as { serverVersion?: number | null };
    return {
      opId: o.opId,
      tenantId: o.tenantId,
      deviceId: o.deviceId,
      entity: o.entity,
      recordId: o.recordId,
      status: o.status as LoggedOp['status'],
      serverVersion: serverVersion ?? null,
    };
  }

  /** False when the op is in the log already; a parallel request is waited for. */
  async logOp(db: TxClient, op: LoggedOp): Promise<boolean> {
    const { serverVersion, changed, ...row } = op;
    const { count } = await db.syncOpLog.createMany({
      data: [{ ...row, result: { serverVersion, changed } }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  /** As SYSTEM, across tenants. */
  async deleteOpsBefore(db: TxClient, before: Date, limit: number): Promise<number> {
    return db.$executeRaw`
      DELETE FROM sync_op_log WHERE op_id IN (
        SELECT op_id FROM sync_op_log WHERE created_at < ${before} LIMIT ${limit})`;
  }

  /** The versions of a record that ops of this device made. */
  async ownVersions(
    db: TxClient,
    of: { readonly tenantId: string; readonly deviceId: string; readonly recordId: string },
  ): Promise<ReadonlySet<number>> {
    const rows = await db.syncOpLog.findMany({ where: of, select: { result: true } });
    return new Set(
      rows.flatMap((r) => {
        const { serverVersion, changed } = r.result as { serverVersion: number | null; changed: boolean };
        return changed && serverVersion !== null ? [serverVersion] : [];
      }),
    );
  }

  async addConflicts(
    db: TxClient,
    record: {
      readonly tenantId: string;
      readonly entity: SyncEntity;
      readonly recordId: string;
      readonly deviceId: string;
      readonly createdAt: Date;
    },
    conflicts: readonly FieldConflict[],
  ): Promise<void> {
    if (conflicts.length === 0) return;
    await db.conflictLog.createMany({
      data: conflicts.map((c) => ({
        ...record,
        id: c.id,
        field: c.field,
        prevValue: json(c.prevValue),
        newValue: json(c.newValue),
      })),
    });
  }

  /** Null when the tenant has no such record; a deleted one still counts. */
  async versionsOf(
    db: TxClient,
    table: TrackedTable,
    tenantId: string,
    id: string,
  ): Promise<RecordVersions | null> {
    const rows = await db.$queryRaw<RecordVersions[]>`
      SELECT version, coalesce(to_jsonb(t) -> 'field_versions', '{}') AS fields
        FROM ${Prisma.raw(`"${table}"`)} t
       WHERE ${ownedBy(table, tenantId)} AND id = ${id}::uuid`;
    return rows[0] ?? null;
  }

  /** The last number drawn, committed or not. */
  async lastSeq(): Promise<bigint> {
    const rows = await this.prisma.$queryRaw<{ seq: bigint }[]>`
      SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS seq FROM sync_seq_global`;
    return rows[0]?.seq ?? 0n;
  }

  /**
   * Those of the tenants with a writing transaction still open. The lock is only tried and let go at once
   * (one statement, one transaction), so a reader never holds up a writer.
   */
  async busyTenants(tenantIds: readonly string[]): Promise<string[]> {
    if (tenantIds.length === 0) return [];
    const rows = await this.prisma.$queryRaw<{ id: string; free: boolean }[]>`
      SELECT id, pg_try_advisory_xact_lock(${FEED_LOCK}::int, hashtext(id)) AS free
        FROM unnest(${[...tenantIds]}::text[]) AS id`;
    return rows.filter((r) => !r.free).map((r) => r.id);
  }

  /** Tenants whose data the devices of `tenantId` must delete. */
  async revokedGrantors(db: TxClient, tenantId: string, after: bigint, upTo: bigint): Promise<string[]> {
    const rows = await db.revocationMarker.findMany({
      where: { granteeTenantId: tenantId, syncSeq: { gt: after, lte: upTo } },
      select: { grantorTenantId: true },
      distinct: ['grantorTenantId'],
    });
    return rows.map((r) => r.grantorTenantId);
  }
}
