import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type OutageData } from '../domain/power-outage.rules';

export interface OutageRow {
  readonly id: string;
  readonly farmId: string;
  readonly data: OutageData;
  readonly createdBy: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Outages of a farm that started in [from, before). */
export interface OutageFilter {
  readonly tenantId: string;
  readonly farmId: string;
  readonly from: Date | null;
  readonly before: Date | null;
}

export interface OutageTotals {
  readonly count: number;
  readonly generatorMinutes: number;
  readonly fuelLitres: string;
  readonly fuelCost: string;
}

const toRow = (o: Prisma.PowerOutageGetPayload<object>): OutageRow => ({
  id: o.id,
  farmId: o.farmId,
  data: {
    startAt: o.startAt,
    endAt: o.endAt,
    generatorMinutes: o.generatorMinutes,
    fuelLitres: o.fuelLitres?.toFixed(2) ?? null,
    fuelCost: o.fuelCost?.toFixed(2) ?? null,
  },
  createdBy: o.createdBy,
  version: o.version,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
});

const inPeriod = (f: OutageFilter): Prisma.PowerOutageWhereInput => ({
  tenantId: f.tenantId,
  farmId: f.farmId,
  startAt: { ...(f.from ? { gte: f.from } : {}), ...(f.before ? { lt: f.before } : {}) },
});

/** Keyset condition for `ORDER BY start_at DESC, id DESC`. The cursor is client input. */
function olderThan(after: CursorPosition): Prisma.PowerOutageWhereInput {
  const startAt = new Date(after.key);
  if (Number.isNaN(startAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { OR: [{ startAt: { lt: startAt } }, { startAt, id: { lt: after.id } }] };
}

/** power_outage access. Runs in the caller's RLS context. */
@Injectable()
export class PowerOutagesRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<OutageRow | null> {
    const o = await db.powerOutage.findFirst({ where: { tenantId, id } });
    return o && toRow(o);
  }

  async findMany(db: TxClient, tenantId: string, ids: readonly string[]): Promise<OutageRow[]> {
    if (ids.length === 0) return [];
    const rows = await db.powerOutage.findMany({
      where: { tenantId, id: { in: [...ids] } },
      orderBy: { id: 'asc' },
    });
    return rows.map(toRow);
  }

  /** Outages with a fuel cost that share some time with [from, before). */
  async withFuel(
    db: TxClient,
    tenantId: string,
    farmId: string,
    from: Date,
    before: Date,
  ): Promise<string[]> {
    const rows = await db.powerOutage.findMany({
      where: {
        tenantId,
        farmId,
        fuelCost: { gt: 0 },
        startAt: { lt: before },
        OR: [{ endAt: null }, { endAt: { gt: from } }],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((o) => o.id);
  }

  /** Another outage of the farm that shares some time with this one; one without an end never ends. */
  async overlapping(
    db: TxClient,
    tenantId: string,
    farmId: string,
    outage: { readonly id: string; readonly startAt: Date; readonly endAt: Date | null },
  ): Promise<string | null> {
    const other = await db.powerOutage.findFirst({
      where: {
        tenantId,
        farmId,
        id: { not: outage.id },
        ...(outage.endAt ? { startAt: { lt: outage.endAt } } : {}),
        OR: [{ endAt: null }, { endAt: { gt: outage.startAt } }],
      },
      select: { id: true },
      orderBy: { startAt: 'asc' },
    });
    return other?.id ?? null;
  }

  /** `farmIds` null = every farm of the tenant. */
  async changes(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly outage: OutageRow }[]> {
    const rows = await db.powerOutage.findMany({
      where: { ...inFeedRange(range), ...(farmIds ? { farmId: { in: [...farmIds] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((o) => ({ seq: o.syncSeq, outage: toRow(o) }));
  }

  async create(
    db: TxClient,
    outage: {
      readonly id: string;
      readonly tenantId: string;
      readonly farmId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: OutageData;
    },
  ): Promise<OutageRow> {
    const { data, ...row } = outage;
    return toRow(await db.powerOutage.create({ data: { ...row, ...data } }));
  }

  async update(db: TxClient, id: string, data: OutageData): Promise<OutageRow> {
    return toRow(await db.powerOutage.update({ where: { id }, data: { ...data } }));
  }

  /** Newest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: OutageFilter,
    limit: number,
    after: CursorPosition | null,
  ): Promise<OutageRow[]> {
    const rows = await db.powerOutage.findMany({
      where: { AND: [inPeriod(filter), after ? olderThan(after) : {}] },
      orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    return rows.map(toRow);
  }

  async totals(db: TxClient, filter: OutageFilter): Promise<OutageTotals> {
    const { _count, _sum } = await db.powerOutage.aggregate({
      where: inPeriod(filter),
      _count: true,
      _sum: { generatorMinutes: true, fuelLitres: true, fuelCost: true },
    });
    return {
      count: _count,
      generatorMinutes: _sum.generatorMinutes ?? 0,
      fuelLitres: _sum.fuelLitres?.toFixed(2) ?? '0.00',
      fuelCost: _sum.fuelCost?.toFixed(2) ?? '0.00',
    };
  }

  /** Start and end only, to add up the durations with the same rule as a single outage. */
  async times(db: TxClient, filter: OutageFilter): Promise<Pick<OutageData, 'startAt' | 'endAt'>[]> {
    return db.powerOutage.findMany({ where: inPeriod(filter), select: { startAt: true, endAt: true } });
  }
}
