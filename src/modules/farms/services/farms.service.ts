import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { type PaginationQuery } from '../../../common/dto/pagination.dto';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  type CreateFarmDto,
  type FarmDetailsDto,
  type FarmResponse,
  type UpdateFarmDto,
} from '../dto/farm.dto';
import { type FarmData, type FarmRow, FarmsRepository } from '../repositories/farms.repository';
import { UnitsRepository } from '../repositories/units.repository';
import { createOnce, sameContent } from './create-once';

/** Applies the optional details of a request: left out = keep, null = clear. */
function withDetails(base: FarmData, dto: FarmDetailsDto): FarmData {
  return {
    ...base,
    ...(dto.unionName !== undefined ? { unionName: dto.unionName } : {}),
    ...(dto.address !== undefined ? { address: dto.address } : {}),
    ...(dto.geo !== undefined
      ? {
          geoLat: dto.geo ? toFixedString(dto.geo.lat, 6) : null,
          geoLng: dto.geo ? toFixedString(dto.geo.lng, 6) : null,
        }
      : {}),
    ...(dto.registrations !== undefined
      ? {
          registrations: dto.registrations.map((r) => ({
            authority: r.authority,
            number: r.number,
            expiresOn: r.expiresOn ?? null,
          })),
        }
      : {}),
    ...(dto.powerBackup !== undefined
      ? {
          powerBackup: dto.powerBackup && {
            type: dto.powerBackup.type,
            capacityKva: dto.powerBackup.capacityKva ? toFixedString(dto.powerBackup.capacityKva, 2) : null,
          },
        }
      : {}),
    ...(dto.contactMobile !== undefined ? { contactMobile: dto.contactMobile } : {}),
  };
}

function farmView(f: FarmRow): FarmResponse {
  const { geoLat, geoLng, ...data } = f.data;
  return {
    id: f.id,
    ...data,
    geo: geoLat !== null && geoLng !== null ? { lat: geoLat, lng: geoLng } : null,
    status: f.status,
    version: f.version,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

/** Farms of the active tenant (FR-TEN-04, FR-FRM-01, -11, -12; wireframes M-09, M-24, M-25, W-08, W-09). */
@Injectable()
export class FarmsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly farms: FarmsRepository,
    private readonly units: UnitsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The farms the member may see: every farm for an OWNER, else the assigned ones. */
  async list(ctx: RequestContext, query: PaginationQuery): Promise<Page<FarmResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const ids = ctx.farmAccess.all ? null : [...ctx.farmAccess.farms.keys()];
    const rows = await this.db.run(toDbContext(ctx), (tx) =>
      this.farms.page(tx, tenantId, ids, limit, after),
    );
    const page = toPage(rows, limit, (f) => ({ key: f.createdAt.toISOString(), id: f.id }));
    return { ...page, items: page.items.map(farmView) };
  }

  async get(ctx: RequestContext, farmId: string): Promise<FarmResponse> {
    const tenantId = this.tenant(ctx);
    const farm = await this.db.run(toDbContext(ctx), (tx) => this.farms.find(tx, tenantId, farmId));
    if (!farm) throw new DomainError('NOT_FOUND');
    return farmView(farm);
  }

  async create(ctx: RequestContext, dto: CreateFarmDto): Promise<FarmResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = withDetails(
      {
        name: dto.name,
        type: dto.type,
        district: dto.district,
        upazila: dto.upazila,
        unionName: null,
        address: null,
        geoLat: null,
        geoLng: null,
        registrations: [],
        powerBackup: null,
        contactMobile: null,
      },
      dto,
    );
    const farm = await createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.farms.findAny(tx, tenantId, id);
        if (!existing)
          return this.farms.create(tx, { id, tenantId, createdBy: ctx.userId, createdAt: now, data });
        if (existing.deletedAt || !sameContent(existing.data, data)) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        return existing;
      }),
    );
    return farmView(farm);
  }

  async update(
    ctx: RequestContext,
    farmId: string,
    dto: UpdateFarmDto,
    version: number,
  ): Promise<FarmResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.farms.lock(tx, tenantId, farmId);
      const farm = await this.farms.find(tx, tenantId, farmId);
      if (!farm) throw new DomainError('NOT_FOUND');
      if (farm.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: farm.version },
        ]);
      }
      const data = withDetails(
        {
          ...farm.data,
          name: dto.name ?? farm.data.name,
          type: dto.type ?? farm.data.type,
          district: dto.district ?? farm.data.district,
          upazila: dto.upazila ?? farm.data.upazila,
        },
        dto,
      );
      return farmView(sameContent(farm.data, data) ? farm : await this.farms.update(tx, farmId, data));
    });
  }

  /**
   * Soft delete with its units (SRS §7.3). A farm with a running cycle stays: units in ACTIVE stand for
   * active batches until batches exist (B14).
   */
  async remove(ctx: RequestContext, farmId: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    await this.db.run(toDbContext(ctx), async (tx) => {
      if (!(await this.farms.lock(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
      const unitIds = await this.units.activeUnitIds(tx, tenantId, farmId);
      if (unitIds.length > 0) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'farmId', issue: 'hasActiveUnits', unitIds }]);
      }
      await this.farms.softDelete(tx, tenantId, farmId, now);
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
