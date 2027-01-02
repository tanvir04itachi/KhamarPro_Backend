import { Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { toFixedString } from '../../../shared/money';
import { dealerOf } from '../domain/dealer-of';
import { type DealerProfileResponse, type UpdateDealerProfileDto } from '../dto/profile.dto';
import {
  DealerProfileRepository,
  type ProfileData,
  type ProfileRow,
} from '../repositories/dealer-profile.repository';

const view = ({ data, version }: ProfileRow): DealerProfileResponse => ({ ...data, version });

/** The shop (FR-DLR-01; wireframe D-01). */
@Injectable()
export class DealerProfileService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly profiles: DealerProfileRepository,
  ) {}

  async get(ctx: RequestContext): Promise<DealerProfileResponse> {
    const tenantId = dealerOf(ctx);
    const profile = await this.db.run(toDbContext(ctx), (tx) => this.profiles.find(tx, tenantId));
    if (!profile) throw new DomainError('NOT_FOUND');
    return view(profile);
  }

  async update(
    ctx: RequestContext,
    dto: UpdateDealerProfileDto,
    version: number,
  ): Promise<DealerProfileResponse> {
    const tenantId = dealerOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.profiles.lock(tx, tenantId);
      const old = await this.profiles.find(tx, tenantId);
      if (!old) throw new DomainError('NOT_FOUND');
      if (old.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: old.version },
        ]);
      }
      const data = changed(old.data, dto);
      if (sameContent(old.data, data)) return view(old);
      const next = version + 1;
      await this.profiles.save(tx, tenantId, data, next);
      return view({ data, version: next });
    });
  }
}

/** Left out = keep, null = clear. */
function changed(old: ProfileData, dto: UpdateDealerProfileDto): ProfileData {
  return {
    shopName: dto.shopName?.trim() ?? old.shopName,
    district: dto.district?.trim() ?? old.district,
    upazila: dto.upazila?.trim() ?? old.upazila,
    location:
      dto.location === undefined
        ? old.location
        : dto.location && {
            lat: toFixedString(dto.location.lat, 6),
            lng: toFixedString(dto.location.lng, 6),
          },
    products: dto.products ?? old.products,
    brands: dto.brands?.map((b) => b.trim()) ?? old.brands,
    tradeLicenceNo:
      dto.tradeLicenceNo === undefined ? old.tradeLicenceNo : dto.tradeLicenceNo?.trim() || null,
  };
}
