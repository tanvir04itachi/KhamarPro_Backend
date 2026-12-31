import { Injectable } from '@nestjs/common';
import { type AlertSeverity, type AlertStatus, type AlertType, type Prisma } from '@prisma/client';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { AlertsRepository, visible } from '../repositories/alerts.repository';
import { audienceOf } from './alerts.service';

/** What a message about an alert says. */
export interface AlertNotice {
  readonly id: string;
  readonly farmId: string;
  readonly batchId: string | null;
  readonly unitId: string | null;
  readonly type: AlertType;
  readonly severity: AlertSeverity;
  readonly status: AlertStatus;
  readonly figures: Readonly<Record<string, unknown>>;
  readonly farm: string;
  readonly unit: string | null;
  readonly batch: string | null;
}

/** Alerts for the notifications module. */
@Injectable()
export class AlertNoticeService {
  constructor(private readonly alerts: AlertsRepository) {}

  async find(tx: TxClient, tenantId: string, id: string): Promise<AlertNotice | null> {
    const a = await this.alerts.byId(tx, tenantId, id);
    return (
      a && {
        id: a.id,
        farmId: a.farmId,
        batchId: a.batchId,
        unitId: a.batch?.unitId ?? null,
        type: a.type,
        severity: a.severity,
        status: a.status,
        figures: a.params,
        farm: a.farm.name,
        unit: a.batch?.unit.name ?? null,
        batch: a.batch ? (a.batch.name ?? a.batch.code) : null,
      }
    );
  }

  /** The alerts a member may see, as a condition on them. */
  visibleTo(ctx: RequestContext): Prisma.AlertWhereInput {
    const { scope, types } = audienceOf(ctx);
    return visible(scope, types);
  }
}
