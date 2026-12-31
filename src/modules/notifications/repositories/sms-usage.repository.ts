import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';

export interface SmsUsage {
  readonly segmentsSent: number;
  /** Null: no limit. */
  readonly quota: number | null;
}

/** sms_usage access: the parts a tenant used in a month (FR-NOT-03). Runs in the caller's RLS context. */
@Injectable()
export class SmsUsageRepository {
  async of(db: TxClient, tenantId: string, month: string): Promise<SmsUsage> {
    const row = await db.smsUsage.findUnique({
      where: { tenantId_month: { tenantId, month } },
      select: { segmentsSent: true, quota: true },
    });
    return row ?? { segmentsSent: 0, quota: null };
  }

  /** Takes parts from the month in one step, so that two messages never share the last one. */
  async take(db: TxClient, tenantId: string, month: string, segments: number, now: Date): Promise<boolean> {
    await db.$executeRaw`
      INSERT INTO sms_usage (id, tenant_id, month, updated_at)
      VALUES (${uuid7(now.getTime())}::uuid, ${tenantId}::uuid, ${month}, ${now})
      ON CONFLICT (tenant_id, month) DO NOTHING`;
    const taken = await db.$executeRaw`
      UPDATE sms_usage SET segments_sent = segments_sent + ${segments}, updated_at = ${now}
       WHERE tenant_id = ${tenantId}::uuid AND month = ${month}
         AND (quota IS NULL OR segments_sent + ${segments} <= quota)`;
    return taken === 1;
  }

  async giveBack(db: TxClient, tenantId: string, month: string, segments: number): Promise<void> {
    await db.smsUsage.update({
      where: { tenantId_month: { tenantId, month } },
      data: { segmentsSent: { decrement: segments } },
    });
  }
}
