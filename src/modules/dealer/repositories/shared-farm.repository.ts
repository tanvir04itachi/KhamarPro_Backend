import { Injectable } from '@nestjs/common';
import { type AlertSeverity, type AlertType, type BatchStatus, type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';

const MAX_BATCHES = 200;
const MAX_ALERTS = 100;

export interface SharedBatch {
  readonly id: string;
  readonly code: string;
  readonly name: string | null;
  readonly farmId: string;
  readonly farmName: string;
  readonly unitName: string;
  readonly speciesId: string;
  readonly status: BatchStatus;
  readonly startDate: Date;
  readonly ageDays: number | null;
  readonly stage: string | null;
  readonly initialQty: number;
  readonly population: number | null;
  readonly deaths: number | null;
  readonly mortalityPct: Prisma.Decimal | null;
}

export interface SharedAlert {
  readonly id: string;
  readonly batchId: string | null;
  readonly type: AlertType;
  readonly severity: AlertSeverity;
  readonly params: unknown;
  readonly firstSeenAt: Date;
}

/** What a farm shares with the dealer: only the consented_* views, which check the consent themselves. */
@Injectable()
export class SharedFarmRepository {
  async farmName(db: TxClient, farmerTenantId: string): Promise<string | null> {
    const t = await db.tenant.findUnique({ where: { id: farmerTenantId }, select: { name: true } });
    return t?.name ?? null;
  }

  /** Running batches first, the newest first. */
  async batches(db: TxClient, farmerTenantId: string): Promise<SharedBatch[]> {
    return db.$queryRaw<SharedBatch[]>`
      SELECT b.id, b.code, b.name, b.farm_id AS "farmId", b.farm_name AS "farmName", b.unit_name AS "unitName",
             b.species_id AS "speciesId", b.status::text AS status, b.start_date AS "startDate",
             b.age_days AS "ageDays", b.stage, b.initial_qty AS "initialQty", b.population,
             m.cum_mortality AS deaths, m.mortality_pct AS "mortalityPct"
        FROM consented_batch b
        LEFT JOIN consented_batch_mortality m ON m.tenant_id = b.tenant_id AND m.batch_id = b.id
       WHERE b.tenant_id = ${farmerTenantId}::uuid
       ORDER BY b.status = 'ACTIVE' DESC, b.start_date DESC, b.id DESC
       LIMIT ${MAX_BATCHES}`;
  }

  async alerts(db: TxClient, farmerTenantId: string): Promise<SharedAlert[]> {
    return db.$queryRaw<SharedAlert[]>`
      SELECT id, batch_id AS "batchId", type::text AS type, severity::text AS severity, params,
             first_seen_at AS "firstSeenAt"
        FROM consented_alert
       WHERE tenant_id = ${farmerTenantId}::uuid
       ORDER BY first_seen_at DESC, id DESC
       LIMIT ${MAX_ALERTS}`;
  }

  /** The batch is one the farm shares. */
  async seesBatch(db: TxClient, farmerTenantId: string, batchId: string): Promise<boolean> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM consented_batch WHERE tenant_id = ${farmerTenantId}::uuid AND id = ${batchId}::uuid`;
    return rows.length > 0;
  }
}
