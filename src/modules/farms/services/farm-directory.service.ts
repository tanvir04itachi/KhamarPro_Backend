import { Injectable } from '@nestjs/common';

import { type FarmScopePort, type RequestContext, toDbContext } from '../../../common/auth';
import { type Formatter } from '../../../common/i18n/format';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { FarmsRepository } from '../repositories/farms.repository';
import { UnitsRepository } from '../repositories/units.repository';

/** Where a unit stands; a deleted unit still names its farm, so its limit never widens. */
export interface UnitPlace {
  readonly farmId: string;
  readonly deleted: boolean;
}

/** Which farms and units exist, for the farm scope guard and for the modules that assign them. */
@Injectable()
export class FarmDirectoryService implements FarmScopePort {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly farms: FarmsRepository,
    private readonly units: UnitsRepository,
  ) {}

  async farmOfUnit(ctx: RequestContext, unitId: string): Promise<string | null> {
    const tenantId = ctx.tenantId;
    if (!tenantId) return null;
    const unit = await this.db.run(toDbContext(ctx), (tx) => this.units.find(tx, tenantId, unitId));
    return unit?.farmId ?? null;
  }

  /** Where a unit stands, also a deleted one; null when the tenant never had it. */
  async unitPlace(ctx: RequestContext, unitId: string): Promise<UnitPlace | null> {
    const { tenantId } = ctx;
    if (!tenantId) return null;
    const places = await this.db.run(toDbContext(ctx), (tx) => this.unitPlaces(tx, tenantId, [unitId]));
    return places.get(unitId) ?? null;
  }

  /** As unitPlace, for a farm as a whole. */
  async farmPlace(ctx: RequestContext, farmId: string): Promise<(UnitPlace & { unitId: null }) | null> {
    const { tenantId } = ctx;
    if (!tenantId) return null;
    const farm = await this.db.run(toDbContext(ctx), (tx) => this.farms.findAny(tx, tenantId, farmId));
    return farm && { farmId, unitId: null, deleted: farm.deletedAt !== null };
  }

  /** The head of a printed document (FR-SAL-05); a deleted farm still has its papers. */
  async letterhead(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    f: Formatter,
  ): Promise<{ readonly name: string; readonly lines: readonly string[] }> {
    const farm = await this.farms.findAny(tx, tenantId, farmId);
    if (!farm) throw new DomainError('NOT_FOUND');
    const { name, address, upazila, district, contactMobile } = farm.data;
    return {
      name,
      lines: [
        ...(address ? [address] : []),
        `${upazila}, ${district}`,
        ...(contactMobile ? [f.mobile(contactMobile)] : []),
      ],
    };
  }

  /** Locks a farm that is not deleted; false when there is none. */
  async lockFarm(tx: TxClient, tenantId: string, farmId: string): Promise<boolean> {
    return this.farms.lock(tx, tenantId, farmId);
  }

  /** Which of these farms exist in the tenant and are not deleted. */
  async liveFarmIds(tx: TxClient, tenantId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
    return new Set(ids.length > 0 ? await this.farms.liveIds(tx, tenantId, ids) : []);
  }

  /** The area of each unit in m², also of a deleted one. */
  async unitAreas(
    tx: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    return ids.length > 0 ? this.units.areas(tx, tenantId, ids) : new Map<string, string>();
  }

  async unitPlaces(
    tx: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, UnitPlace>> {
    const rows = ids.length > 0 ? await this.units.places(tx, tenantId, ids) : [];
    return new Map(rows.map((u) => [u.id, { farmId: u.farmId, deleted: u.deleted }]));
  }
}
