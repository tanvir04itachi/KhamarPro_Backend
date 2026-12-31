import { Inject, Injectable } from '@nestjs/common';
import { type AlertType, type Prisma } from '@prisma/client';
import { type Capability } from '@khamarpro/shared';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type BatchScope, batchScopeOf, writtenAt } from '../../batches';
import { isUnattended } from '../domain/escalation';
import { isAdvisory, statusAt, visibleTypes } from '../domain/alert.rules';
import {
  type AcknowledgeAlertDto,
  type AlertDetailResponse,
  type AlertResponse,
  type ListAlertsQuery,
  type ResolveAlertDto,
  type SnoozeAlertDto,
  type TickChecklistDto,
} from '../dto/alert.dto';
import { type AlertRow, AlertsRepository } from '../repositories/alerts.repository';
import { AlertEscalationService } from './alert-escalation.service';

const MAX_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const invalid = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

/** Which alerts a member sees: those of their farms and units about things their role may read. */
export const audienceOf = (
  ctx: RequestContext,
): { readonly scope: BatchScope; readonly types: readonly AlertType[] } => ({
  scope: batchScopeOf(ctx.farmAccess, undefined),
  types: visibleTypes(ctx.capabilities),
});

/**
 * The inbox (FR-ALT-04, FR-ALT-12; wireframes M-18, M-19, W-07). A resolved alert is final: what a phone
 * did with it offline in the meantime changes nothing and is no error.
 */
@Injectable()
export class AlertsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly alerts: AlertsRepository,
    private readonly escalation: AlertEscalationService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListAlertsQuery): Promise<Page<AlertDetailResponse>> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const filter = {
      tenantId,
      types: visibleTypes(ctx.capabilities).filter((t) => query.type === undefined || t === query.type),
      scope: batchScopeOf(ctx.farmAccess, query.farmId?.toLowerCase()),
      batchId: query.batchId?.toLowerCase(),
      severity: query.severity,
      status: query.status,
      now,
    };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.alerts.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (a) => ({ key: a.createdAt.toISOString(), id: a.id }));
    return { ...page, items: page.items.map((a) => detailView(a, now)) };
  }

  async get(ctx: RequestContext, id: string): Promise<AlertDetailResponse> {
    const tenantId = this.tenant(ctx);
    const alert = await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id));
    return detailView(alert, this.clock.now());
  }

  /** Seen; somebody looks after it. */
  acknowledge(ctx: RequestContext, id: string, dto: AcknowledgeAlertDto): Promise<AlertDetailResponse> {
    this.assertMay(ctx, 'alert.handle');
    return this.change(ctx, id, dto, (alert, at) =>
      alert.status === 'ACKNOWLEDGED'
        ? null
        : {
            status: 'ACKNOWLEDGED',
            acknowledgedBy: ctx.userId,
            acknowledgedAt: at,
            acknowledgedDeviceId: ctx.deviceId,
          },
    );
  }

  /** Out of the way until a time; then it is open again. */
  snooze(ctx: RequestContext, id: string, dto: SnoozeAlertDto): Promise<AlertDetailResponse> {
    this.assertMay(ctx, 'alert.handle');
    const until = new Date(dto.until);
    const act = (alert: AlertRow, at: Date): Prisma.AlertUncheckedUpdateInput | null => {
      if (alert.status === 'SNOOZED' && alert.snoozedUntil?.getTime() === until.getTime()) return null;
      if (until <= at) throw invalid('until', 'inPast');
      if (until.getTime() - at.getTime() > MAX_SNOOZE_MS) throw invalid('until', 'tooLate');
      return {
        status: 'SNOOZED',
        snoozedBy: ctx.userId,
        snoozedAt: at,
        snoozedUntil: until,
        snoozedDeviceId: ctx.deviceId,
      };
    };
    return this.change(ctx, id, dto, act, async (tx, alert) => {
      if (isUnattended(alert)) await this.escalation.watch(tx, alert.tenantId, id, until);
    });
  }

  resolve(ctx: RequestContext, id: string, dto: ResolveAlertDto): Promise<AlertDetailResponse> {
    this.assertMay(ctx, 'alert.resolve');
    return this.change(ctx, id, dto, (_, at) => ({
      status: 'RESOLVED',
      resolution: 'PERSON',
      resolvedBy: ctx.userId,
      resolvedAt: at,
      resolvedDeviceId: ctx.deviceId,
      resolutionNote: dto.note?.trim() ?? null,
    }));
  }

  /** One thing of the checklist done, or not after all. */
  tick(ctx: RequestContext, id: string, dto: TickChecklistDto): Promise<AlertDetailResponse> {
    this.assertMay(ctx, 'alert.handle');
    return this.change(ctx, id, dto, (alert, at) => {
      const item = alert.checklist.find((i) => i.key === dto.itemKey);
      if (!item) throw invalid('itemKey', 'notFound');
      if (item.done === dto.done) return null;
      const by = dto.done
        ? { done: true, doneBy: ctx.userId, doneAt: at.toISOString() }
        : { done: false, doneBy: null, doneAt: null };
      const checklist = alert.checklist.map((i) => (i === item ? { ...i, ...by } : i));
      return { checklist: checklist as unknown as Prisma.InputJsonValue };
    });
  }

  /** For the sync: 404 unless the member may see it. */
  async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id));
  }

  /** Reads the alert again under its lock; `act` returns null when there is nothing left to do. */
  private async change(
    ctx: RequestContext,
    id: string,
    dto: AcknowledgeAlertDto,
    act: (alert: AlertRow, at: Date) => Prisma.AlertUncheckedUpdateInput | null,
    after?: (tx: TxClient, alert: AlertRow) => Promise<void>,
  ): Promise<AlertDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const at = writtenAt(dto.clientCreatedAt === undefined ? null : new Date(dto.clientCreatedAt), now);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.visible(tx, ctx, tenantId, id);
      await this.alerts.lock(tx, tenantId, id);
      const alert = await this.visible(tx, ctx, tenantId, id);
      const data = alert.status === 'RESOLVED' ? null : act(alert, at);
      if (!data) return detailView(alert, now);
      const changed = await this.alerts.update(tx, id, data);
      await after?.(tx, changed);
      return detailView(changed, now);
    });
  }

  private async visible(tx: TxClient, ctx: RequestContext, tenantId: string, id: string): Promise<AlertRow> {
    const alert = await this.alerts.find(tx, tenantId, id, audienceOf(ctx));
    if (!alert) throw new DomainError('NOT_FOUND');
    return alert;
  }

  /** The sync has one permission for all actions on an alert; REST has checked it already. */
  private assertMay(ctx: RequestContext, capability: Capability): void {
    if (!ctx.capabilities.has(capability)) {
      throw new DomainError('FORBIDDEN_ROLE', [{ field: 'action', issue: 'capability', capability }]);
    }
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

/** As stored: a device works out itself when a snooze is over. */
export function alertView(a: AlertRow): AlertResponse {
  return {
    id: a.id,
    farmId: a.farmId,
    batchId: a.batchId,
    type: a.type,
    severity: a.severity,
    status: a.status,
    params: a.params,
    threshold: a.threshold,
    checklist: a.checklist,
    suggestions: a.suggestions,
    advisory: isAdvisory(a.type),
    firstSeenAt: a.firstSeenAt.toISOString(),
    acknowledgedBy: a.acknowledgedBy,
    acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
    snoozedBy: a.snoozedBy,
    snoozedUntil: a.snoozedUntil?.toISOString() ?? null,
    escalatedAt: a.escalatedAt?.toISOString() ?? null,
    resolution: a.resolution,
    resolvedBy: a.resolvedBy,
    resolvedAt: a.resolvedAt?.toISOString() ?? null,
    resolutionNote: a.resolutionNote,
    version: a.version,
  };
}

function detailView(a: AlertRow, now: Date): AlertDetailResponse {
  return {
    ...alertView(a),
    status: statusAt(a, now),
    farmName: a.farm.name,
    unitId: a.batch?.unitId ?? null,
    batchCode: a.batch?.code ?? null,
    batchName: a.batch?.name ?? null,
  };
}
