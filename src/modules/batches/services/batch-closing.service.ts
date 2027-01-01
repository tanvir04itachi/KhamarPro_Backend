import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toDecimal, toFixedString } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { UnitCycleService } from '../../farms';
import {
  assertAllAccountedFor,
  assertOpen,
  assertTotals,
  closeGraceDays,
  unitsLeft,
} from '../domain/batch.rules';
import { type BatchDetailResponse } from '../dto/batch.response';
import {
  type AdjustmentResponse,
  type CloseBatchDto,
  type CreateAdjustmentDto,
} from '../dto/close-batch.dto';
import { type AdjustmentRow, BatchKpiRepository } from '../repositories/batch-kpi.repository';
import { BatchesRepository } from '../repositories/batches.repository';
import { BatchKpiService } from './batch-kpi.service';
import { batchDetailView } from './batches.service';

const DAY_MS = 86_400_000;

function adjustmentView(a: AdjustmentRow): AdjustmentResponse {
  return {
    id: a.id,
    batchId: a.batchId,
    mortality: a.mortality,
    culls: a.culls,
    lost: a.lost,
    feedKg: a.feedKg,
    reason: a.reason,
    createdBy: a.createdBy,
    createdAt: a.createdAt.toISOString(),
  };
}

/** Closing a batch (FR-BAT-07, BR-02) and correcting a closed one (AC-13; wireframes M-35, W-18). */
@Injectable()
export class BatchClosingService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly batches: BatchesRepository,
    private readonly adjustments: BatchKpiRepository,
    private readonly kpis: BatchKpiService,
    private readonly unitCycle: UnitCycleService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async close(ctx: RequestContext, batchId: string, dto: CloseBatchDto): Promise<BatchDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const culls = dto.culls ?? 0;
    const lost = dto.lost ?? 0;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.batches.getForUpdate(tx, tenantId, batchId);
      if (!batch) throw new DomainError('NOT_FOUND');
      assertOpen(batch);
      const current = (await this.kpis.forBatches(tx, tenantId, [batch])).get(batchId);
      assertAllAccountedFor(current?.population ?? batch.data.initialQty, culls + lost);
      if (culls + lost > 0) {
        if (dto.reason === undefined) {
          throw new DomainError('VALIDATION_FAILED', [{ field: 'reason', issue: 'required' }]);
        }
        await this.adjustments.addAdjustment(tx, {
          id: uuid7(now.getTime()),
          tenantId,
          batchId,
          kind: 'CLOSE_REMAINDER',
          culls,
          lost,
          reason: dto.reason,
          createdBy: ctx.userId,
          createdAt: now,
        });
      }
      const graceDays = closeGraceDays(await this.batches.tenantSettings(tx, tenantId));
      const graceUntil = new Date(now.getTime() + graceDays * DAY_MS);
      const closed = await this.batches.close(tx, batchId, now, graceUntil);
      await this.unitCycle.endIfIdle(tx, ctx, batch.unitId, batch.code, now, () =>
        this.batches.activeInUnit(tx, tenantId, batch.unitId),
      );
      const figures = await this.kpis.refresh(tx, tenantId, closed);
      await this.adjustments.addClosingCost(tx, tenantId, batchId, now, figures);
      return batchDetailView(closed, figures);
    });
  }

  /** The adjustment row is the audit record: who, when, what and why. It can never be changed. */
  async adjust(ctx: RequestContext, batchId: string, dto: CreateAdjustmentDto): Promise<AdjustmentResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const change = {
      mortality: dto.mortality ?? 0,
      culls: dto.culls ?? 0,
      lost: dto.lost ?? 0,
      feedKg: toFixedString(dto.feedKg ?? '0', 3),
      reason: dto.reason,
    };
    if (!change.mortality && !change.culls && !change.lost && toDecimal(change.feedKg).isZero()) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'body', issue: 'nothingToChange' }]);
    }
    const row = await createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const batch = await this.batches.getForUpdate(tx, tenantId, batchId);
        if (!batch) throw new DomainError('NOT_FOUND');
        const existing = await this.adjustments.findAdjustment(tx, tenantId, id);
        if (existing) {
          const { mortality, culls, lost, feedKg, reason } = existing;
          const same =
            existing.batchId === batchId &&
            existing.kind === 'POST_CLOSE' &&
            sameContent(change, { mortality, culls, lost, feedKg, reason });
          if (!same) throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          return existing;
        }
        if (batch.status !== 'CLOSED') {
          throw new DomainError('VALIDATION_FAILED', [{ field: 'batchId', issue: 'notClosed' }]);
        }
        const before = (await this.adjustments.totals(tx, tenantId, [batchId])).get(batchId);
        const totals = {
          mortality: (before?.mortality ?? 0) + change.mortality,
          culls: (before?.culls ?? 0) + change.culls,
          lost: (before?.lost ?? 0) + change.lost,
          sold: before?.sold ?? 0,
          feedKg: toFixedString(toDecimal(before?.feedKg ?? '0').plus(change.feedKg), 3),
          feedCost: before?.feedCost ?? '0.00',
          healthCost: before?.healthCost ?? '0.00',
          expenseCost: before?.expenseCost ?? '0.00',
          overheadCost: before?.overheadCost ?? '0.00',
        };
        const left = unitsLeft(batch.data.initialQty, totals);
        assertTotals(totals, left);
        // A closed batch stays empty (BR-02).
        assertAllAccountedFor(left, 0);
        const added = await this.adjustments.addAdjustment(tx, {
          id,
          tenantId,
          batchId,
          kind: 'POST_CLOSE',
          ...change,
          createdBy: ctx.userId,
          createdAt: now,
        });
        await this.kpis.refresh(tx, tenantId, batch);
        return added;
      }),
    );
    return adjustmentView(row);
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
