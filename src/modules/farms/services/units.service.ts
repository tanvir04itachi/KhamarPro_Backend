import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext, unitLimit } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { assertCapacity, bighaDecimalsOf, normalisedArea } from '../domain/unit.rules';
import { canChangeStatus, endsCycle, nextStatuses } from '../domain/unit-status.rules';
import {
  type ChangeUnitStatusDto,
  type CreateUnitDto,
  type ListUnitsQuery,
  type UnitResponse,
  type UpdateUnitDto,
} from '../dto/unit.dto';
import { FarmsRepository } from '../repositories/farms.repository';
import { type UnitData, type UnitRow, UnitsRepository } from '../repositories/units.repository';
import { createOnce, sameContent } from './create-once';

function unitView(u: UnitRow): UnitResponse {
  const { areaValue, areaUnit, ...data } = u.data;
  return {
    id: u.id,
    farmId: u.farmId,
    ...data,
    area: { value: areaValue, unit: areaUnit },
    status: u.status,
    lastCycleEnd: u.lastCycleEnd?.toISOString().slice(0, 10) ?? null,
    version: u.version,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

/**
 * Sheds, ponds and ghers (FR-FRM-02..05; wireframes M-10, M-26, M-27, W-10). The farm scope guard has
 * already checked that the member may see the farm or unit in the path.
 */
@Injectable()
export class UnitsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly farms: FarmsRepository,
    private readonly units: UnitsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The units of a farm; a member limited to some units sees only those. */
  async list(ctx: RequestContext, farmId: string, query: ListUnitsQuery): Promise<Page<UnitResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const assigned = unitLimit(ctx.farmAccess, farmId);
    const rows = await this.db.run(toDbContext(ctx), async (tx) => {
      if (!(await this.farms.find(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
      const where = { tenantId, farmId, ids: assigned ? [...assigned] : null, status: query.status };
      return this.units.page(tx, where, limit, after);
    });
    const page = toPage(rows, limit, (u) => ({ key: u.createdAt.toISOString(), id: u.id }));
    return { ...page, items: page.items.map(unitView) };
  }

  async get(ctx: RequestContext, unitId: string): Promise<UnitResponse> {
    const tenantId = this.tenant(ctx);
    const unit = await this.db.run(toDbContext(ctx), (tx) => this.units.find(tx, tenantId, unitId));
    if (!unit) throw new DomainError('NOT_FOUND');
    return unitView(unit);
  }

  /** A new unit starts EMPTY. */
  async create(ctx: RequestContext, farmId: string, dto: CreateUnitDto): Promise<UnitResponse> {
    const tenantId = this.tenant(ctx);
    // A member limited to some units could not open the unit they add.
    if (unitLimit(ctx.farmAccess, farmId)) throw new DomainError('FORBIDDEN_FARM');
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    assertCapacity(dto.type, dto.capacity ?? null);

    const unit = await createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        if (!(await this.farms.lock(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
        const bigha = bighaDecimalsOf(await this.units.tenantSettings(tx, tenantId));
        const data: UnitData = {
          name: dto.name,
          type: dto.type,
          capacity: dto.capacity ?? null,
          areaValue: toFixedString(dto.area.value, 3),
          areaUnit: dto.area.unit,
          areaSqm: normalisedArea(dto.area, bigha),
          depthM: dto.depthM ? toFixedString(dto.depthM, 2) : null,
          waterSource: dto.waterSource ?? null,
          allowMultipleActiveBatches: dto.allowMultipleActiveBatches ?? false,
        };
        const existing = await this.units.findAny(tx, tenantId, id);
        if (!existing) {
          return this.units.create(tx, { id, tenantId, farmId, createdBy: ctx.userId, createdAt: now, data });
        }
        if (existing.deletedAt || existing.farmId !== farmId || !sameContent(existing.data, data)) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        return existing;
      }),
    );
    return unitView(unit);
  }

  /** Everything but the status, which has its own endpoint and log. */
  async update(
    ctx: RequestContext,
    unitId: string,
    dto: UpdateUnitDto,
    version: number,
  ): Promise<UnitResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const unit = await this.units.getForUpdate(tx, tenantId, unitId);
      if (!unit) throw new DomainError('NOT_FOUND');
      if (unit.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: unit.version },
        ]);
      }
      const old = unit.data;
      const data: UnitData = {
        name: dto.name ?? old.name,
        type: dto.type ?? old.type,
        capacity: dto.capacity !== undefined ? dto.capacity : old.capacity,
        ...(dto.area
          ? {
              areaValue: toFixedString(dto.area.value, 3),
              areaUnit: dto.area.unit,
              areaSqm: normalisedArea(
                dto.area,
                bighaDecimalsOf(await this.units.tenantSettings(tx, tenantId)),
              ),
            }
          : { areaValue: old.areaValue, areaUnit: old.areaUnit, areaSqm: old.areaSqm }),
        depthM: dto.depthM !== undefined ? dto.depthM && toFixedString(dto.depthM, 2) : old.depthM,
        waterSource: dto.waterSource !== undefined ? dto.waterSource : old.waterSource,
        allowMultipleActiveBatches: dto.allowMultipleActiveBatches ?? old.allowMultipleActiveBatches,
      };
      assertCapacity(data.type, data.capacity);
      return unitView(sameContent(old, data) ? unit : await this.units.update(tx, unitId, data));
    });
  }

  /** FR-FRM-05. The status the unit already has is accepted without a log row, so a retry is safe. */
  async changeStatus(ctx: RequestContext, unitId: string, dto: ChangeUnitStatusDto): Promise<UnitResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const unit = await this.units.getForUpdate(tx, tenantId, unitId);
      if (!unit) throw new DomainError('NOT_FOUND');
      if (unit.status === dto.status) return unitView(unit);
      if (!canChangeStatus(unit.status, dto.status)) {
        throw new DomainError('VALIDATION_FAILED', [
          { field: 'status', issue: 'transition', from: unit.status, allowed: nextStatuses(unit.status) },
        ]);
      }
      const updated = await this.units.setStatus(tx, {
        logId: uuid7(now.getTime()),
        tenantId,
        unitId,
        from: unit.status,
        to: dto.status,
        note: dto.note ?? null,
        changedBy: ctx.userId,
        changedAt: now,
        // A DATE column: midnight UTC of the Dhaka day.
        lastCycleEnd: endsCycle(unit.status, dto.status)
          ? new Date(`${dhakaDate(now).toString()}T00:00:00Z`)
          : null,
      });
      return unitView(updated);
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
