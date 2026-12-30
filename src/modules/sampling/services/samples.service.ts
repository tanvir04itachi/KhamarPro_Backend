import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { biomassKg, curveTargetAt } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchRow, populationOn, type Removal } from '../../batches';
import {
  againstTarget,
  assertAlive,
  grams,
  growthPoints,
  sampleFigures,
  toSampleData,
} from '../domain/sample.rules';
import {
  type CreateSampleDto,
  type GrowthCurveResponse,
  type ListSamplesQuery,
  type SampleDetailResponse,
  type SampleResponse,
} from '../dto/sample.dto';
import { type SampleRow, SamplesRepository } from '../repositories/samples.repository';

/** Weight samples and the growth curve of a batch (FR-SMP-01..03; wireframes M-72, M-73). */
@Injectable()
export class SamplesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly samples: SamplesRepository,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    ctx: RequestContext,
    batchId: string,
    query: ListSamplesQuery,
  ): Promise<Page<SampleDetailResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, batchId);
      const filter = { tenantId, batchId, from: query.from, to: query.to };
      const page = toPage(await this.samples.page(tx, filter, limit, after), limit, (s) => ({
        key: s.data.sampleDate,
        id: s.id,
      }));
      const removals = await this.ledger.removals(tx, tenantId, batchId);
      return { ...page, items: page.items.map((s) => detailView(s, batch, removals)) };
    });
  }

  /** The latest sample gives the batch its average weight, biomass, FCR and growth. */
  async create(ctx: RequestContext, batchId: string, dto: CreateSampleDto): Promise<SampleDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = toSampleData(dto);
    const figures = sampleFigures(data);
    const clientCreatedAt = dto.clientCreatedAt === undefined ? null : new Date(dto.clientCreatedAt);
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const batch = await this.ledger.lock(tx, tenantId, batchId);
        const existing = await this.samples.find(tx, tenantId, id);
        if (existing) {
          if (existing.batchId !== batchId || !sameContent(existing.data, data)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return detailView(existing, batch, await this.ledger.removals(tx, tenantId, batchId));
        }
        this.ledger.assertRecordable(batch, now);
        const day = { date: data.sampleDate, field: 'sampleDate', clientCreatedAt };
        await this.ledger.assertDay(tx, ctx, tenantId, batch, day, now);
        const removals = await this.ledger.removals(tx, tenantId, batchId);
        const dayBefore = LocalDate.parse(data.sampleDate).addDays(-1);
        assertAlive(data.sampleCount, populationOn(batch.data.initialQty, removals, dayBefore));
        const saved = await this.samples.create(tx, {
          id,
          tenantId,
          batchId,
          data,
          ...figures,
          clientCreatedAt,
          createdBy: ctx.userId,
          createdAt: now,
        });
        await this.ledger.settle(tx, tenantId, batch);
        return detailView(saved, batch, removals);
      }),
    );
  }

  async growthCurve(ctx: RequestContext, batchId: string): Promise<GrowthCurveResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, batchId);
      const startDate = LocalDate.parse(batch.data.startDate);
      return {
        batchId,
        ageDays: Math.max(0, startDate.daysUntil(dhakaDate(batch.closedAt ?? this.clock.now()))),
        target: (batch.template?.curves ?? [])
          .flatMap((c) =>
            c.weightG === null ? [] : [{ ageDays: c.day, weightG: toFixedString(c.weightG, 3) }],
          )
          .sort((a, b) => a.ageDays - b.ageDays),
        actual: growthPoints({
          startDate,
          initialAvgWeightKg: batch.data.initialAvgWeightKg,
          samples: await this.samples.lastPerDay(tx, tenantId, batchId),
          targetAt: (age) => targetG(batch, age),
        }),
      };
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

const targetG = (batch: BatchRow, ageDays: number) =>
  curveTargetAt(
    (batch.template?.curves ?? []).map((c) => ({ day: c.day, value: c.weightG })),
    ageDays,
  );

export function sampleView(s: SampleRow): SampleResponse {
  return {
    id: s.id,
    batchId: s.batchId,
    ...s.data,
    avgWeightKg: toFixedString(s.avgWeightKg, 3),
    avgWeightG: toFixedString(grams(s.avgWeightKg), 3),
    cvPct: s.cvPct,
    version: s.version,
    recordedBy: s.createdBy,
    createdAt: s.createdAt.toISOString(),
  };
}

function detailView(s: SampleRow, batch: BatchRow, removals: readonly Removal[]): SampleDetailResponse {
  const date = LocalDate.parse(s.data.sampleDate);
  const ageDays = LocalDate.parse(batch.data.startDate).daysUntil(date);
  const population = populationOn(batch.data.initialQty, removals, date);
  return {
    ...sampleView(s),
    ageDays,
    ...againstTarget(s.avgWeightKg, targetG(batch, ageDays)),
    population,
    biomassKg: toFixedString(biomassKg(population, s.avgWeightKg), 3),
  };
}
