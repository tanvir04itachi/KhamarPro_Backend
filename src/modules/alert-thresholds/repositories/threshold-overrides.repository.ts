import { Injectable } from '@nestjs/common';
import { type AlertType, type Prisma, type ThresholdScope } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

export interface OverrideKey {
  readonly tenantId: string;
  readonly scopeId: string;
  readonly type: AlertType;
}

/** alert_threshold_override access. Runs in the caller's RLS context. */
@Injectable()
export class ThresholdOverridesRepository {
  async of(
    db: TxClient,
    tenantId: string,
    scopeIds: readonly string[],
  ): Promise<{ readonly scope: ThresholdScope; readonly type: AlertType; readonly params: unknown }[]> {
    return db.alertThresholdOverride.findMany({
      where: { tenantId, scopeId: { in: [...scopeIds] } },
      select: { scope: true, type: true, params: true },
    });
  }

  async save(
    db: TxClient,
    key: OverrideKey,
    row: {
      readonly id: string;
      readonly scope: ThresholdScope;
      readonly params: Prisma.InputJsonObject;
      readonly updatedBy: string;
      readonly now: Date;
    },
  ): Promise<void> {
    const { id, scope, params, updatedBy, now } = row;
    await db.alertThresholdOverride.upsert({
      where: { tenantId_scopeId_type: { ...key } },
      create: { ...key, id, scope, params, updatedBy, createdAt: now, updatedAt: now },
      update: { params, updatedBy, updatedAt: now },
    });
  }

  async remove(db: TxClient, key: OverrideKey): Promise<void> {
    await db.alertThresholdOverride.deleteMany({ where: { ...key } });
  }
}
