import { Injectable } from '@nestjs/common';
import { type EntrySource, type LateApprovalStatus, Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import {
  type CauseCount,
  type Day,
  type EntryData,
  type FeedLine,
  feedTotalKg,
  sumByCause,
} from '../domain/daily-record.rules';

export interface EntryRow {
  readonly id: string;
  readonly batchId: string;
  readonly recordDate: string;
  readonly data: EntryData;
  readonly feedKg: string;
  readonly details: readonly CauseCount[];
  readonly source: EntrySource;
  readonly deviceId: string;
  readonly enteredBy: string;
  readonly isLate: boolean;
  readonly lateReason: string | null;
  readonly lateApprovalStatus: LateApprovalStatus | null;
  readonly clientCreatedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DayRow extends Day {
  readonly recordDate: string;
}

export interface RevisionRow {
  readonly changes: unknown;
  readonly reason: string | null;
  readonly changedBy: string;
  readonly changedAt: Date;
}

const WITH_DETAILS = {
  details: { select: { causeId: true, count: true } },
} satisfies Prisma.DailyRecordEntryInclude;
type EntryRecord = Prisma.DailyRecordEntryGetPayload<{ include: typeof WITH_DETAILS }>;
type DayRecord = Prisma.DailyRecordGetPayload<object>;

/** A DATE column holds midnight UTC of the calendar day. */
const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);
const toDay = (date: Date): string => date.toISOString().slice(0, 10);

const toEntry = (e: EntryRecord): EntryRow => ({
  id: e.id,
  batchId: e.batchId,
  recordDate: toDay(e.recordDate),
  data: {
    mortality: e.mortality,
    culls: e.culls,
    // Written only by this repository, from validated DTOs.
    feed: e.feed as unknown as FeedLine[],
    waterL: e.waterL?.toFixed(3) ?? null,
    tempC: e.tempC?.toFixed(2) ?? null,
    humidityPct: e.humidityPct?.toFixed(2) ?? null,
    tasksDone: e.tasksDone,
    notes: e.notes,
  },
  feedKg: e.feedKg.toFixed(3),
  details: sumByCause(e.details),
  source: e.source,
  deviceId: e.deviceId,
  enteredBy: e.enteredBy,
  isLate: e.isLate,
  lateReason: e.lateReason,
  lateApprovalStatus: e.lateApprovalStatus,
  clientCreatedAt: e.clientCreatedAt,
  version: e.version,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});

const toDayRow = (d: DayRecord): DayRow => ({
  recordDate: toDay(d.recordDate),
  mortality: d.mortality,
  culls: d.culls,
  feedKg: d.feedKg.toFixed(3),
  waterL: d.waterL?.toFixed(3) ?? null,
  tempC: d.tempC?.toFixed(2) ?? null,
  humidityPct: d.humidityPct?.toFixed(2) ?? null,
  tasksDone: d.tasksDone,
  notes: d.notes,
  entryCount: d.entryCount,
  conflictFlag: d.conflictFlag,
});

const toColumns = (d: EntryData) => ({
  ...d,
  tasksDone: [...d.tasksDone],
  feed: d.feed as unknown as Prisma.InputJsonValue,
  feedKg: feedTotalKg(d.feed),
});

/** Daily entries, their details and edits, and the merged day. Runs in the caller's RLS context. */
@Injectable()
export class DailyRecordsRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<EntryRow | null> {
    const e = await db.dailyRecordEntry.findFirst({ where: { tenantId, id }, include: WITH_DETAILS });
    return e ? toEntry(e) : null;
  }

  async findMany(
    db: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, EntryRow>> {
    const rows = await db.dailyRecordEntry.findMany({
      where: { tenantId, id: { in: [...ids] } },
      include: WITH_DETAILS,
    });
    return new Map(rows.map((e) => [e.id, toEntry(e)]));
  }

  /** The entries of some days, in the order they were last written. */
  async ofDays(
    db: TxClient,
    tenantId: string,
    batchId: string,
    dates: readonly string[],
  ): Promise<EntryRow[]> {
    const rows = await db.dailyRecordEntry.findMany({
      where: { tenantId, batchId, recordDate: { in: dates.map(toColumn) } },
      include: WITH_DETAILS,
      orderBy: { syncSeq: 'asc' },
    });
    return rows.map(toEntry);
  }

  async create(
    db: TxClient,
    entry: {
      readonly id: string;
      readonly tenantId: string;
      readonly batchId: string;
      readonly recordDate: string;
      readonly source: EntrySource;
      readonly deviceId: string;
      readonly enteredBy: string;
      readonly isLate: boolean;
      readonly lateReason: string | null;
      readonly lateApprovalStatus: LateApprovalStatus | null;
      readonly clientCreatedAt: Date | null;
      readonly createdAt: Date;
      readonly data: EntryData;
    },
  ): Promise<void> {
    const { data, recordDate, ...row } = entry;
    await db.dailyRecordEntry.create({
      data: { ...row, recordDate: toColumn(recordDate), ...toColumns(data) },
    });
  }

  /** Also after a change of the details only, so the entry moves in the change feed. */
  async update(db: TxClient, id: string, data: EntryData): Promise<void> {
    await db.dailyRecordEntry.update({ where: { id }, data: toColumns(data) });
  }

  async setApproval(db: TxClient, id: string, lateApprovalStatus: LateApprovalStatus): Promise<void> {
    await db.dailyRecordEntry.update({ where: { id }, data: { lateApprovalStatus } });
  }

  async findDetail(
    db: TxClient,
    tenantId: string,
    id: string,
  ): Promise<({ entryId: string } & CauseCount) | null> {
    return db.mortalityDetail.findFirst({
      where: { tenantId, id },
      select: { entryId: true, causeId: true, count: true },
    });
  }

  async addDetails(
    db: TxClient,
    entry: {
      readonly tenantId: string;
      readonly batchId: string;
      readonly recordDate: string;
      readonly id: string;
    },
    rows: readonly (CauseCount & { readonly id: string })[],
    by: { readonly createdBy: string; readonly createdAt: Date },
  ): Promise<void> {
    if (rows.length === 0) return;
    await db.mortalityDetail.createMany({
      data: rows.map((d) => ({
        ...d,
        ...by,
        tenantId: entry.tenantId,
        batchId: entry.batchId,
        recordDate: toColumn(entry.recordDate),
        entryId: entry.id,
      })),
    });
  }

  async addRevision(
    db: TxClient,
    revision: {
      readonly id: string;
      readonly tenantId: string;
      readonly entryId: string;
      readonly changes: Readonly<Record<string, { readonly from: unknown; readonly to: unknown }>>;
      readonly reason: string | null;
      readonly changedBy: string;
      readonly changedAt: Date;
    },
  ): Promise<void> {
    await db.dailyRecordRevision.create({
      data: { ...revision, changes: revision.changes as unknown as Prisma.InputJsonValue },
    });
  }

  async revisions(db: TxClient, tenantId: string, entryId: string): Promise<RevisionRow[]> {
    return db.dailyRecordRevision.findMany({
      where: { tenantId, entryId },
      orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
      select: { changes: true, reason: true, changedBy: true, changedAt: true },
    });
  }

  async saveDay(db: TxClient, tenantId: string, batchId: string, date: string, day: Day): Promise<void> {
    const recordDate = toColumn(date);
    await db.dailyRecord.upsert({
      where: { batchId_recordDate: { batchId, recordDate } },
      create: { tenantId, batchId, recordDate, ...day },
      update: day,
    });
  }

  async day(db: TxClient, tenantId: string, batchId: string, date: string): Promise<DayRow | null> {
    const d = await db.dailyRecord.findFirst({ where: { tenantId, batchId, recordDate: toColumn(date) } });
    return d ? toDayRow(d) : null;
  }

  /** Newest day first. Returns one row more than `limit`. */
  async days(
    db: TxClient,
    where: {
      readonly tenantId: string;
      readonly batchId: string;
      readonly from: string | undefined;
      readonly to: string | undefined;
      /** Only days before this one. */
      readonly before: string | null;
    },
    limit: number,
  ): Promise<DayRow[]> {
    const rows = await db.dailyRecord.findMany({
      where: {
        tenantId: where.tenantId,
        batchId: where.batchId,
        recordDate: {
          ...(where.from ? { gte: toColumn(where.from) } : {}),
          ...(where.to ? { lte: toColumn(where.to) } : {}),
          ...(where.before ? { lt: toColumn(where.before) } : {}),
        },
      },
      orderBy: { recordDate: 'desc' },
      take: limit + 1,
    });
    return rows.map(toDayRow);
  }

  /** Names of the people in a record. A person who left the tenant keeps their entries. */
  async names(db: TxClient, userIds: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
    const rows = await db.appUser.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((u) => [u.id, u.name]));
  }
}
