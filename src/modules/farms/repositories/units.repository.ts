import { Injectable } from '@nestjs/common';
import { type AreaUnit, type Prisma, type UnitStatus, type UnitType } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';

/** The editable fields of a unit, with decimals as fixed-scale strings. */
export interface UnitData {
  readonly name: string;
  readonly type: UnitType;
  readonly capacity: number | null;
  readonly areaValue: string;
  readonly areaUnit: AreaUnit;
  readonly areaSqm: string;
  readonly depthM: string | null;
  readonly waterSource: string | null;
  readonly allowMultipleActiveBatches: boolean;
}

export interface UnitRow {
  readonly id: string;
  readonly farmId: string;
  readonly data: UnitData;
  readonly status: UnitStatus;
  readonly lastCycleEnd: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt: Date | null;
}

type UnitRecord = Prisma.UnitGetPayload<object>;

const toUnit = (u: UnitRecord): UnitRow => ({
  id: u.id,
  farmId: u.farmId,
  data: {
    name: u.name,
    type: u.type,
    capacity: u.capacity,
    areaValue: u.areaValue.toFixed(3),
    areaUnit: u.areaUnit,
    areaSqm: u.areaSqm.toFixed(3),
    depthM: u.depthM?.toFixed(2) ?? null,
    waterSource: u.waterSource,
    allowMultipleActiveBatches: u.allowMultipleActiveBatches,
  },
  status: u.status,
  lastCycleEnd: u.lastCycleEnd,
  version: u.version,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
  deletedAt: u.deletedAt,
});

/** unit and unit_status_log access (FR-FRM-02..05). Runs in the caller's RLS context. */
@Injectable()
export class UnitsRepository {
  /** Any unit of the tenant with this id, deleted ones included (client-id replays). */
  async findAny(db: TxClient, tenantId: string, id: string): Promise<UnitRow | null> {
    const u = await db.unit.findFirst({ where: { tenantId, id } });
    return u ? toUnit(u) : null;
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<UnitRow | null> {
    const u = await db.unit.findFirst({ where: { tenantId, id, deletedAt: null } });
    return u ? toUnit(u) : null;
  }

  /** The live unit, locked against a concurrent edit or status change. */
  async getForUpdate(db: TxClient, tenantId: string, id: string): Promise<UnitRow | null> {
    await db.$queryRaw`
      SELECT 1 FROM unit WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return this.find(db, tenantId, id);
  }

  async areas(db: TxClient, tenantId: string, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await db.unit.findMany({
      where: { tenantId, id: { in: [...ids] } },
      select: { id: true, areaSqm: true },
    });
    return new Map(rows.map((u) => [u.id, u.areaSqm.toFixed(3)]));
  }

  /** Deleted units too. `places` null = every unit of the tenant; `units` null = the whole farm. */
  async changes(
    db: TxClient,
    range: FeedRange,
    places: readonly { readonly farmId: string; readonly units: readonly string[] | null }[] | null,
  ): Promise<{ readonly seq: bigint; readonly unit: UnitRow }[]> {
    const rows = await db.unit.findMany({
      where: {
        ...inFeedRange(range),
        ...(places
          ? {
              OR: places.map((p) => ({
                farmId: p.farmId,
                ...(p.units ? { id: { in: [...p.units] } } : {}),
              })),
            }
          : {}),
      },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((u) => ({ seq: u.syncSeq, unit: toUnit(u) }));
  }

  /** Oldest first; `ids` null = every unit of the farm. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    where: {
      readonly tenantId: string;
      readonly farmId: string;
      readonly ids: readonly string[] | null;
      readonly status: UnitStatus | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<UnitRow[]> {
    const rows = await db.unit.findMany({
      where: {
        tenantId: where.tenantId,
        farmId: where.farmId,
        deletedAt: null,
        ...(where.ids ? { id: { in: [...where.ids] } } : {}),
        ...(where.status ? { status: where.status } : {}),
        ...(after ? { OR: afterPosition(after) } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toUnit);
  }

  async create(
    db: TxClient,
    unit: {
      readonly id: string;
      readonly tenantId: string;
      readonly farmId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: UnitData;
    },
  ): Promise<UnitRow> {
    const { data, ...row } = unit;
    return toUnit(await db.unit.create({ data: { ...row, ...data } }));
  }

  async update(db: TxClient, id: string, data: UnitData): Promise<UnitRow> {
    return toUnit(await db.unit.update({ where: { id }, data }));
  }

  /** Changes the status and appends the change to unit_status_log. */
  async setStatus(
    db: TxClient,
    change: {
      readonly logId: string;
      readonly tenantId: string;
      readonly unitId: string;
      readonly from: UnitStatus;
      readonly to: UnitStatus;
      readonly note: string | null;
      readonly changedBy: string;
      readonly changedAt: Date;
      /** Set when the change ends a cycle. */
      readonly lastCycleEnd: Date | null;
    },
  ): Promise<UnitRow> {
    await db.unitStatusLog.create({
      data: {
        id: change.logId,
        tenantId: change.tenantId,
        unitId: change.unitId,
        fromStatus: change.from,
        toStatus: change.to,
        note: change.note,
        changedBy: change.changedBy,
        changedAt: change.changedAt,
      },
    });
    return toUnit(
      await db.unit.update({
        where: { id: change.unitId },
        data: {
          status: change.to,
          ...(change.lastCycleEnd ? { lastCycleEnd: change.lastCycleEnd } : {}),
        },
      }),
    );
  }

  async activeUnitIds(db: TxClient, tenantId: string, farmId: string): Promise<string[]> {
    const rows = await db.unit.findMany({
      where: { tenantId, farmId, status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    return rows.map((u) => u.id);
  }

  /** The farm of each unit, deleted units included and marked. */
  async places(
    db: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<{ id: string; farmId: string; deleted: boolean }[]> {
    const rows = await db.unit.findMany({
      where: { tenantId, id: { in: [...ids] } },
      select: { id: true, farmId: true, deletedAt: true },
    });
    return rows.map((u) => ({ id: u.id, farmId: u.farmId, deleted: u.deletedAt !== null }));
  }

  /** The current tenant's settings (tenant_self_select), for the regional bigha. */
  async tenantSettings(db: TxClient, tenantId: string): Promise<unknown> {
    const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    return t?.settings;
  }
}
