import { Inject, Injectable } from '@nestjs/common';
import { type AlertType, type SpeciesGroup } from '@prisma/client';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchRow } from '../../batches';
import { type AlertRule, CatalogService } from '../../catalog';
import { FarmDirectoryService } from '../../farms';
import {
  isOfFarm,
  isWatched,
  type Params,
  paramIssue,
  resolve,
  rulesFor,
  type Threshold,
  type ThresholdLayer,
  type Thresholds,
  usableParams,
} from '../domain/threshold.rules';
import {
  type SetThresholdDto,
  type ThresholdResponse,
  type ThresholdsQuery,
} from '../dto/alert-thresholds.dto';
import { ThresholdOverridesRepository } from '../repositories/threshold-overrides.repository';

/** What the thresholds are asked for. Without a farm: those of the tenant. */
export interface ThresholdPlace {
  readonly tenantId: string;
  readonly farmId: string | null;
  readonly batch: Pick<BatchRow, 'id' | 'speciesGroup' | 'template'> | null;
}

const invalid = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

/** Which threshold applies where, and how the owner changes it (FR-ALT-02, FR-ALT-13; W-ALT-01). */
@Injectable()
export class AlertThresholdsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly overrides: ThresholdOverridesRepository,
    private readonly catalog: CatalogService,
    private readonly batches: BatchLedgerService,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The rules of the platform. Read them before opening the transaction that needs them. */
  rules(): Promise<AlertRule[]> {
    return this.catalog.alertRules();
  }

  /** For one batch or for what belongs to a farm as a whole; one threshold per type. */
  async at(tx: TxClient, rules: readonly AlertRule[], place: ThresholdPlace): Promise<Thresholds> {
    const group = place.batch?.speciesGroup ?? null;
    const own = rulesFor(rules, group).filter((r) => (place.batch ? true : isOfFarm(r.type)));
    return new Map((await this.resolved(tx, own, place)).map((t) => [t.type, t]));
  }

  /** The effective thresholds of a batch, a farm or the tenant, with where each comes from. */
  async list(ctx: RequestContext, query: ThresholdsQuery): Promise<ThresholdResponse[]> {
    const tenantId = this.tenant(ctx);
    const rules = await this.rules();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const place = await this.placeOf(tx, ctx, tenantId, {
        farmId: query.farmId?.toLowerCase() ?? null,
        batchId: query.batchId?.toLowerCase() ?? null,
      });
      const group: SpeciesGroup | null = place.batch?.speciesGroup ?? null;
      return (await this.resolved(tx, rulesFor(rules, group), place)).map(view);
    });
  }

  /** Replaces what the tenant, farm or batch says about a type; `params: null` goes back to the default. */
  async set(ctx: RequestContext, dto: SetThresholdDto): Promise<ThresholdResponse[]> {
    const tenantId = this.tenant(ctx);
    const { scope, type, params } = dto;
    if (!isWatched(type)) throw invalid('type', 'notSupported');
    if ((scope === 'TENANT') !== (dto.scopeId === undefined)) {
      throw invalid('scopeId', scope === 'TENANT' ? 'notForTenant' : 'required');
    }
    if (scope === 'BATCH' && isOfFarm(type)) throw invalid('scope', 'notForBatch');
    if (params) assertParams(type, params);
    const scopeId = dto.scopeId?.toLowerCase() ?? tenantId;
    const rules = await this.rules();
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const place = await this.placeOf(tx, ctx, tenantId, {
        farmId: scope === 'FARM' ? scopeId : null,
        batchId: scope === 'BATCH' ? scopeId : null,
      });
      if (place.batch?.status === 'CLOSED') throw new DomainError('BATCH_CLOSED');
      const own = rulesFor(rules, place.batch?.speciesGroup ?? null).filter((r) => r.type === type);
      const unknown = Object.keys(params ?? {}).find((p) => !own.some((r) => Object.hasOwn(r.params, p)));
      if (unknown !== undefined) throw invalid(`params.${unknown}`, 'notForThisSpecies');
      const key = { tenantId, scopeId, type };
      if (params) {
        const row = { id: uuid7(now.getTime()), scope, params: params as Params, updatedBy: ctx.userId, now };
        await this.overrides.save(tx, key, row);
      } else {
        await this.overrides.remove(tx, key);
      }
      return (await this.resolved(tx, own, place)).map(view);
    });
  }

  private async placeOf(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    ids: { readonly farmId: string | null; readonly batchId: string | null },
  ): Promise<ThresholdPlace & { readonly batch: BatchRow | null }> {
    const { farmId, batchId } = ids;
    if (batchId !== null) {
      const batch = await this.batches.find(tx, tenantId, batchId);
      assertCanSeePlace(ctx.farmAccess, batch);
      if (farmId !== null && batch.farmId !== farmId) throw invalid('batchId', 'otherFarm');
      return { tenantId, farmId: batch.farmId, batch };
    }
    if (farmId !== null) {
      assertCanSeePlace(ctx.farmAccess, { farmId, unitId: null });
      if (!(await this.farms.liveFarmIds(tx, tenantId, [farmId])).has(farmId)) {
        throw new DomainError('NOT_FOUND');
      }
    }
    return { tenantId, farmId, batch: null };
  }

  private async resolved(
    tx: TxClient,
    rules: readonly AlertRule[],
    { tenantId, farmId, batch }: ThresholdPlace,
  ): Promise<Threshold[]> {
    const scopeIds = [tenantId, farmId, batch?.id ?? null].filter((id) => id !== null);
    const saved = await this.overrides.of(tx, tenantId, scopeIds);
    return rules.map((rule) => {
      const layer = (level: ThresholdLayer['level'], params: unknown): ThresholdLayer => ({
        level,
        params: usableParams(rule.type, params),
      });
      const own = (scope: 'TENANT' | 'FARM' | 'BATCH'): ThresholdLayer =>
        layer(scope, saved.find((o) => o.scope === scope && o.type === rule.type)?.params);
      const template = layer('TEMPLATE', batch?.template?.thresholds[rule.type]);
      return resolve(rule, [template, own('TENANT'), own('FARM'), own('BATCH')]);
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

function assertParams(type: AlertType, params: Readonly<Record<string, unknown>>): void {
  const names = Object.keys(params);
  if (names.length === 0) throw invalid('params', 'empty');
  const wrong = names.flatMap((name) => {
    const issue = paramIssue(type, name, params[name]);
    return issue ? [{ field: `params.${name}`, issue }] : [];
  });
  if (wrong.length > 0) throw new DomainError('VALIDATION_FAILED', wrong);
}

const view = (t: Threshold): ThresholdResponse => ({
  type: t.type,
  speciesGroup: t.group,
  severity: t.severity,
  params: t.params,
  level: t.level,
  levels: t.layers,
});
