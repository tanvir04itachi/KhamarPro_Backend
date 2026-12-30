import { Injectable } from '@nestjs/common';
import { type FarmType, Prisma } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type PowerBackupDto, type RegistrationDto } from '../dto/farm.dto';

/** The editable fields of a farm, with decimals as fixed-scale strings. */
export interface FarmData {
  readonly name: string;
  readonly type: FarmType;
  readonly district: string;
  readonly upazila: string;
  readonly unionName: string | null;
  readonly address: string | null;
  readonly geoLat: string | null;
  readonly geoLng: string | null;
  readonly registrations: readonly RegistrationDto[];
  readonly powerBackup: PowerBackupDto | null;
  readonly contactMobile: string | null;
}

export interface FarmRow {
  readonly id: string;
  readonly data: FarmData;
  readonly status: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt: Date | null;
}

type FarmRecord = Prisma.FarmGetPayload<object>;

const toFarm = (f: FarmRecord): FarmRow => ({
  id: f.id,
  data: {
    name: f.name,
    type: f.type,
    district: f.district,
    upazila: f.upazila,
    unionName: f.unionName,
    address: f.address,
    geoLat: f.geoLat?.toFixed(6) ?? null,
    geoLng: f.geoLng?.toFixed(6) ?? null,
    // Written only by this repository, from validated DTOs.
    registrations: f.registrations as unknown as RegistrationDto[],
    powerBackup: f.powerBackup as unknown as PowerBackupDto | null,
    contactMobile: f.contactMobile,
  },
  status: f.status,
  version: f.version,
  createdAt: f.createdAt,
  updatedAt: f.updatedAt,
  deletedAt: f.deletedAt,
});

const toColumns = (d: FarmData) => ({
  ...d,
  registrations: d.registrations as unknown as Prisma.InputJsonValue,
  powerBackup: d.powerBackup === null ? Prisma.DbNull : (d.powerBackup as unknown as Prisma.InputJsonValue),
});

/** farm access (FR-FRM-01). Runs in the caller's RLS context. */
@Injectable()
export class FarmsRepository {
  /** Any farm of the tenant with this id, deleted ones included (client-id replays). */
  async findAny(db: TxClient, tenantId: string, id: string): Promise<FarmRow | null> {
    const f = await db.farm.findFirst({ where: { tenantId, id } });
    return f ? toFarm(f) : null;
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<FarmRow | null> {
    const f = await db.farm.findFirst({ where: { tenantId, id, deletedAt: null } });
    return f ? toFarm(f) : null;
  }

  /**
   * Locks the live farm row, so an edit, a delete and a new unit do not overlap. Rows that only name the
   * farm can still be added: a feed entry must not wait for a purchase that waits for it (deadlock).
   */
  async lock(db: TxClient, tenantId: string, id: string): Promise<boolean> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM farm
       WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND deleted_at IS NULL
         FOR NO KEY UPDATE`;
    return rows.length > 0;
  }

  /** Oldest first; `ids` null = every farm of the tenant. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    tenantId: string,
    ids: readonly string[] | null,
    limit: number,
    after: CursorPosition | null,
  ): Promise<FarmRow[]> {
    const rows = await db.farm.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(ids ? { id: { in: [...ids] } } : {}),
        ...(after ? { OR: afterPosition(after) } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toFarm);
  }

  /** Deleted farms too; `ids` null = every farm of the tenant. */
  async changes(
    db: TxClient,
    range: FeedRange,
    ids: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly farm: FarmRow }[]> {
    const rows = await db.farm.findMany({
      where: { ...inFeedRange(range), ...(ids ? { id: { in: [...ids] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((f) => ({ seq: f.syncSeq, farm: toFarm(f) }));
  }

  async create(
    db: TxClient,
    farm: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: FarmData;
    },
  ): Promise<FarmRow> {
    const { data, ...row } = farm;
    return toFarm(await db.farm.create({ data: { ...row, ...toColumns(data) } }));
  }

  async update(db: TxClient, id: string, data: FarmData): Promise<FarmRow> {
    return toFarm(await db.farm.update({ where: { id }, data: toColumns(data) }));
  }

  /**
   * Soft-deletes the farm with its units (SRS §7.3) and ends the members' assignments to it, so no
   * farm list or token context names a farm that cannot be opened.
   */
  async softDelete(db: TxClient, tenantId: string, id: string, at: Date): Promise<void> {
    await db.unit.updateMany({ where: { tenantId, farmId: id, deletedAt: null }, data: { deletedAt: at } });
    await db.farm.update({ where: { id }, data: { deletedAt: at } });
    await db.farmAccess.deleteMany({ where: { tenantId, farmId: id } });
  }

  /** Which of these farms exist and are not deleted. */
  async liveIds(db: TxClient, tenantId: string, ids: readonly string[]): Promise<string[]> {
    const rows = await db.farm.findMany({
      where: { tenantId, id: { in: [...ids] }, deletedAt: null },
      select: { id: true },
    });
    return rows.map((f) => f.id);
  }
}
