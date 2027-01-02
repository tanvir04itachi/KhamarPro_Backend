import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';

export interface ProfileData {
  readonly shopName: string;
  readonly district: string | null;
  readonly upazila: string | null;
  readonly location: { readonly lat: string; readonly lng: string } | null;
  readonly products: readonly string[];
  readonly brands: readonly string[];
  readonly tradeLicenceNo: string | null;
}

export interface ProfileRow {
  readonly data: ProfileData;
  /** 0 until it is saved for the first time. */
  readonly version: number;
}

/** The shop of a dealer: its name and place are those of the tenant, the rest is dealer_profile. */
@Injectable()
export class DealerProfileRepository {
  async find(db: TxClient, tenantId: string): Promise<ProfileRow | null> {
    const t = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, district: true, upazila: true, dealerProfile: true },
    });
    if (!t) return null;
    const p = t.dealerProfile;
    return {
      data: {
        shopName: t.name,
        district: t.district,
        upazila: t.upazila,
        location: p?.geoLat && p.geoLng ? { lat: p.geoLat.toFixed(6), lng: p.geoLng.toFixed(6) } : null,
        products: p?.products ?? [],
        brands: p?.brands ?? [],
        tradeLicenceNo: p?.tradeLicenceNo ?? null,
      },
      version: p?.version ?? 0,
    };
  }

  async lock(db: TxClient, tenantId: string): Promise<void> {
    await db.$queryRaw`SELECT 1 FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
  }

  async save(db: TxClient, tenantId: string, data: ProfileData, version: number): Promise<void> {
    const { shopName: name, district, upazila, location, ...rest } = data;
    await db.tenant.update({ where: { id: tenantId }, data: { name, district, upazila } });
    const own = {
      ...rest,
      products: [...rest.products],
      brands: [...rest.brands],
      geoLat: location?.lat ?? null,
      geoLng: location?.lng ?? null,
      version,
    };
    await db.dealerProfile.upsert({ where: { tenantId }, create: { tenantId, ...own }, update: own });
  }
}
