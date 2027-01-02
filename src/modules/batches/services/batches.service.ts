import { Inject, Injectable } from '@nestjs/common';

import { canSeeFarm, canSeeUnit, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchTemplatesService } from '../../catalog';
import { DealerLinksService } from '../../dealer';
import { UnitCycleService } from '../../farms';
import { SupplierDirectoryService } from '../../suppliers';
import { assertOpen, assertPlacedBy } from '../domain/batch.rules';
import { batchCode, batchCodePrefix } from '../domain/batch-code';
import { type BatchKpis } from '../domain/batch-kpis';
import {
  type BatchDetailsDto,
  type CreateBatchDto,
  type ListBatchesQuery,
  type UpdateBatchDto,
} from '../dto/batch.dto';
import { BatchDetailResponse, BatchResponse } from '../dto/batch.response';
import { BatchKpiRepository } from '../repositories/batch-kpi.repository';
import { type BatchData, type BatchRow, BatchesRepository } from '../repositories/batches.repository';
import { batchScopeOf } from '../domain/batch-scope';
import { BatchKpiService, placementCostOf } from './batch-kpi.service';
import { BatchLifecycleService } from './batch-lifecycle.service';

/** What was placed: changing it rewrites every figure, so only an OWNER may, with a reason (M-34). */
const PLACEMENT = ['startDate', 'initialQty', 'initialAvgWeightKg', 'unitCost', 'extraCosts'] as const;

/** Applies the optional details of a request: left out = keep, null = clear. */
function withDetails(base: BatchData, dto: BatchDetailsDto): BatchData {
  return {
    ...base,
    ...(dto.name !== undefined ? { name: dto.name } : {}),
    ...(dto.breedId !== undefined ? { breedId: dto.breedId?.toLowerCase() ?? null } : {}),
    ...(dto.sourceSupplierId !== undefined
      ? { sourceSupplierId: dto.sourceSupplierId?.toLowerCase() ?? null }
      : {}),
    ...(dto.supplierBatchRef !== undefined ? { supplierBatchRef: dto.supplierBatchRef } : {}),
    ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    ...(dto.initialAvgWeightKg !== undefined
      ? { initialAvgWeightKg: dto.initialAvgWeightKg && toFixedString(dto.initialAvgWeightKg, 3) }
      : {}),
    ...(dto.extraCosts !== undefined
      ? {
          extraCosts: dto.extraCosts.map((c) => ({
            category: c.category,
            amount: toFixedString(c.amount, 2),
          })),
        }
      : {}),
  };
}

function fieldsOf(b: BatchRow, kpis: BatchKpis): BatchResponse {
  return {
    id: b.id,
    code: b.code,
    farmId: b.farmId,
    unitId: b.unitId,
    speciesId: b.speciesId,
    status: b.status,
    cultureMode: b.cultureMode,
    fundingType: b.fundingType,
    dealerLinkId: b.dealerLinkId,
    ...b.data,
    ageDays: kpis.ageDays,
    stage: kpis.stage,
    population: kpis.population,
    templateVersion: b.template?.version ?? null,
    closedAt: b.closedAt?.toISOString() ?? null,
    closeGraceUntil: b.closeGraceUntil?.toISOString() ?? null,
    version: b.version,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
    placementCost: placementCostOf(b.data),
  };
}

/** Who pays for it: a batch on credit names its dealer (FR-BAT-14). */
function fundingOf(dto: CreateBatchDto): Pick<BatchRow, 'fundingType' | 'dealerLinkId'> {
  const fundingType = dto.fundingType ?? 'CASH';
  const dealerLinkId = dto.dealerLinkId?.toLowerCase() ?? null;
  const onCredit = fundingType === 'DEALER_CREDIT';
  if (onCredit !== (dealerLinkId !== null)) {
    const issue = onCredit ? 'required' : 'onlyForDealerCredit';
    throw new DomainError('VALIDATION_FAILED', [{ field: 'dealerLinkId', issue }]);
  }
  return { fundingType, dealerLinkId };
}

/** A class instance: @FinanceField() is read from the class. */
export function batchDetailView(b: BatchRow, kpis: BatchKpis): BatchDetailResponse {
  return Object.assign(new BatchDetailResponse(), fieldsOf(b, kpis), { template: b.template });
}

/**
 * Batches (FR-BAT-01, -02, -05, -10; wireframes M-31..M-34, W-15..W-17). For routes with a batch in the
 * path the farm scope guard has already checked that the member may see it.
 */
@Injectable()
export class BatchesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly batches: BatchesRepository,
    private readonly adjustments: BatchKpiRepository,
    private readonly kpis: BatchKpiService,
    private readonly templates: BatchTemplatesService,
    private readonly unitCycle: UnitCycleService,
    private readonly suppliers: SupplierDirectoryService,
    private readonly dealers: DealerLinksService,
    private readonly lifecycle: BatchLifecycleService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The batches the member may see: every one for an OWNER, else those of the assigned farms or units. */
  async list(ctx: RequestContext, query: ListBatchesQuery): Promise<Page<BatchResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const where = {
      tenantId,
      scope: batchScopeOf(ctx.farmAccess, query.farmId?.toLowerCase()),
      status: query.status,
      speciesId: query.species,
    };
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.batches.page(tx, where, limit, after);
      const page = toPage(rows, limit, (b) => ({ key: b.createdAt.toISOString(), id: b.id }));
      const kpis = await this.kpis.forBatches(tx, tenantId, page.items);
      const items = page.items.map((b) =>
        Object.assign(new BatchResponse(), fieldsOf(b, kpis.get(b.id) ?? this.kpis.compute(b, undefined))),
      );
      return { ...page, items };
    });
  }

  async get(ctx: RequestContext, batchId: string): Promise<BatchDetailResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.batches.find(tx, tenantId, batchId);
      if (!batch) throw new DomainError('NOT_FOUND');
      const kpis = await this.kpis.forBatches(tx, tenantId, [batch]);
      return batchDetailView(batch, kpis.get(batch.id) ?? this.kpis.compute(batch, undefined));
    });
  }

  /** Places a batch: copies the template (INV-10) and puts the unit to work (INV-03). */
  async create(ctx: RequestContext, dto: CreateBatchDto): Promise<BatchDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const place = { farmId: dto.farmId.toLowerCase(), unitId: dto.unitId.toLowerCase() };
    if (!canSeeFarm(ctx.farmAccess, place.farmId)) throw new DomainError('NOT_FOUND');
    const funding = fundingOf(dto);
    const startDate = LocalDate.parse(dto.startDate);
    assertPlacedBy(startDate, dhakaDate(now));

    const data = withDetails(
      {
        name: null,
        breedId: null,
        startDate: startDate.toString(),
        initialQty: dto.initialQty,
        initialAvgWeightKg: null,
        unitCost: toFixedString(dto.unitCost, 2),
        extraCosts: [],
        sourceSupplierId: null,
        supplierBatchRef: null,
        notes: null,
      },
      dto,
    );
    const speciesId = dto.speciesId.toLowerCase();
    const templateId = dto.templateId?.toLowerCase();
    const { species, template } = await this.templates.forNewBatch({
      speciesId,
      breedId: data.breedId,
      templateId,
    });

    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.batches.findAny(tx, tenantId, id);
        if (existing) {
          const same =
            !existing.deletedAt &&
            sameContent(
              { ...place, ...funding, speciesId, data },
              {
                farmId: existing.farmId,
                unitId: existing.unitId,
                fundingType: existing.fundingType,
                dealerLinkId: existing.dealerLinkId,
                speciesId: existing.speciesId,
                data: existing.data,
              },
            ) &&
            (templateId === undefined || templateId === existing.template?.templateId);
          if (!same) throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          const kpis = await this.kpis.forBatches(tx, tenantId, [existing]);
          return this.placedView(tx, tenantId, existing, kpis.get(id));
        }

        const unit = await this.unitCycle.lock(tx, tenantId, place);
        if (!unit) throw new DomainError('NOT_FOUND');
        if (!canSeeUnit(ctx.farmAccess, place.farmId, place.unitId)) throw new DomainError('FORBIDDEN_FARM');
        const exclusive = !unit.data.allowMultipleActiveBatches;
        if (exclusive) {
          const running = await this.batches.activeInUnit(tx, tenantId, unit.id);
          if (running.length > 0) {
            throw new DomainError('UNIT_OCCUPIED', [
              { field: 'unitId', issue: 'occupied', batchIds: running },
            ]);
          }
        }
        if (data.sourceSupplierId) {
          await this.suppliers.assertExists(tx, tenantId, data.sourceSupplierId, 'sourceSupplierId');
        }
        if (funding.dealerLinkId) {
          await this.dealers.assertActive(tx, tenantId, funding.dealerLinkId, 'dealerLinkId');
        }
        const prefix = batchCodePrefix(species.code, startDate);
        const batch = await this.batches.create(tx, {
          id,
          tenantId,
          ...place,
          exclusive,
          code: batchCode(prefix, await this.batches.nextSequence(tx, tenantId, prefix)),
          speciesId,
          cultureMode: dto.cultureMode ?? 'SINGLE_CYCLE',
          ...funding,
          template,
          createdBy: ctx.userId,
          createdAt: now,
          data,
        });
        await this.unitCycle.start(tx, ctx, unit, batch.code, now);
        const kpis = await this.kpis.refresh(tx, tenantId, batch);
        await this.lifecycle.placed(tx, tenantId, batch, now);
        return this.placedView(tx, tenantId, batch, kpis);
      }),
    );
  }

  private async placedView(
    tx: TxClient,
    tenantId: string,
    batch: BatchRow,
    kpis: BatchKpis | undefined,
  ): Promise<BatchDetailResponse> {
    const view = batchDetailView(batch, kpis ?? this.kpis.compute(batch, undefined));
    const scheduleTaskCount = await this.batches.scheduleTaskCount(tx, tenantId, batch.id);
    return Object.assign(view, { scheduleTaskCount });
  }

  /** M-34. The template stays the one copied at creation, also when the breed changes (BR-06). */
  async update(
    ctx: RequestContext,
    batchId: string,
    dto: UpdateBatchDto,
    version: number,
  ): Promise<BatchDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.batches.getForUpdate(tx, tenantId, batchId);
      if (!batch) throw new DomainError('NOT_FOUND');
      assertOpen(batch);
      if (batch.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: batch.version },
        ]);
      }
      const old = batch.data;
      const data = withDetails(
        {
          ...old,
          startDate: dto.startDate ?? old.startDate,
          initialQty: dto.initialQty ?? old.initialQty,
          unitCost: dto.unitCost ? toFixedString(dto.unitCost, 2) : old.unitCost,
        },
        dto,
      );
      if (sameContent(old, data)) {
        const kpis = await this.kpis.forBatches(tx, tenantId, [batch]);
        return batchDetailView(batch, kpis.get(batchId) ?? this.kpis.compute(batch, undefined));
      }
      if (data.breedId !== old.breedId) {
        await this.templates.forNewBatch({
          speciesId: batch.speciesId,
          breedId: data.breedId,
          templateId: undefined,
        });
      }
      if (data.sourceSupplierId && data.sourceSupplierId !== old.sourceSupplierId) {
        await this.suppliers.assertExists(tx, tenantId, data.sourceSupplierId, 'sourceSupplierId');
      }
      const changed = PLACEMENT.filter((k) => !sameContent({ v: old[k] }, { v: data[k] }));
      if (changed.length > 0) {
        const reason = this.placementReason(ctx, changed, dto.reason);
        const startDate = LocalDate.parse(data.startDate);
        assertPlacedBy(startDate, dhakaDate(now));
        const firstRecord = await this.adjustments.firstRecordDate(tx, tenantId, batchId);
        if (firstRecord && startDate.isAfter(LocalDate.parse(firstRecord))) {
          throw new DomainError('VALIDATION_FAILED', [
            { field: 'startDate', issue: 'afterFirstRecord', firstRecord },
          ]);
        }
        await this.adjustments.addAdjustment(tx, {
          id: uuid7(now.getTime()),
          tenantId,
          batchId,
          kind: 'PLACEMENT',
          changes: Object.fromEntries(changed.map((k) => [k, { from: old[k], to: data[k] }])),
          reason,
          createdBy: ctx.userId,
          createdAt: now,
        });
      }
      const totals = await this.kpis.forBatches(tx, tenantId, [{ ...batch, data }]);
      const left = totals.get(batchId)?.population ?? 0;
      if (left < 0) {
        throw new DomainError('POPULATION_EXCEEDED', [
          { field: 'initialQty', issue: 'belowRecorded', exceededBy: -left },
        ]);
      }
      const updated = await this.batches.update(tx, batchId, data);
      const movedDays = LocalDate.parse(old.startDate).daysUntil(LocalDate.parse(data.startDate));
      if (movedDays !== 0) await this.lifecycle.startMoved(tx, tenantId, updated, movedDays, now);
      return batchDetailView(updated, await this.kpis.refresh(tx, tenantId, updated));
    });
  }

  private placementReason(
    ctx: RequestContext,
    fields: readonly string[],
    reason: string | undefined,
  ): string {
    if (!ctx.capabilities.has('batch.correct_placement')) {
      throw new DomainError(
        'FORBIDDEN_ROLE',
        fields.map((field) => ({ field, issue: 'capability', capability: 'batch.correct_placement' })),
      );
    }
    if (reason === undefined) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'reason', issue: 'required' }]);
    }
    return reason;
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
