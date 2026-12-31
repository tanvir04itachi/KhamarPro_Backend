import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { FEED_DAYS_WINDOW } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, sum, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { AlertThresholdsService, countOf, textOf } from '../../alert-thresholds';
import { FarmDirectoryService } from '../../farms';
import { farmsOf } from '../domain/farms-of';
import { type FeedStock, feedStock, lasting } from '../domain/feed-stock';
import {
  ExpiringLotResponse,
  type ExpiringQuery,
  LotResponse,
  MovementResponse,
  type MovementsQuery,
  StockItemResponse,
  StockResponse,
} from '../dto/stock.dto';
import { ItemsRepository } from '../repositories/items.repository';
import { type LotRow, StockRepository } from '../repositories/stock.repository';

/** What is in store (FR-INV-04, -05; wireframes M-46, M-47, M-51, W-24, W-27). */
@Injectable()
export class StockService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly stock: StockRepository,
    private readonly items: ItemsRepository,
    private readonly farms: FarmDirectoryService,
    private readonly batches: BatchLedgerService,
    private readonly thresholds: AlertThresholdsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(ctx: RequestContext, farm: string): Promise<StockResponse> {
    const tenantId = this.tenant(ctx);
    const farmId = farm.toLowerCase();
    farmsOf(ctx, farmId);
    const rules = await this.thresholds.rules();
    return this.db.run(toDbContext(ctx), async (tx) => {
      if (!(await this.farms.liveFarmIds(tx, tenantId, [farmId])).has(farmId)) {
        throw new DomainError('NOT_FOUND');
      }
      const place = { tenantId, farmId, batch: null };
      const low = (await this.thresholds.at(tx, rules, place)).get('LOW_STOCK');
      if (!low) throw new Error('The catalog has no LOW_STOCK default');
      const lowBelowDays = textOf(low, 'feedDaysBelow');
      const items = await this.stock.overview(tx, tenantId, farmId);
      const use = await this.stock.dailyUse(tx, tenantId, farmId, FEED_DAYS_WINDOW);
      return Object.assign(new StockResponse(), {
        farmId,
        totalValue: toFixedString(sum(items.map((i) => i.value)), 2),
        feed: await this.feedOf(tx, tenantId, farmId, lowBelowDays, items),
        items: items.map((i) =>
          Object.assign(new StockItemResponse(), i, {
            ...lasting(i.qtyOnHand, use.get(i.itemId), lowBelowDays),
          }),
        ),
      });
    });
  }

  /** How long the feed of a farm lasts, for the alerts. */
  async feed(tx: TxClient, tenantId: string, farmId: string, lowBelowDays: string): Promise<FeedStock> {
    return this.feedOf(tx, tenantId, farmId, lowBelowDays, await this.stock.overview(tx, tenantId, farmId));
  }

  /** What expires on a farm up to a day, for the alerts. */
  async expiringOn(tx: TxClient, tenantId: string, farmId: string, until: LocalDate): Promise<LotRow[]> {
    return this.stock.expiring(tx, { tenantId, farmIds: [farmId], until });
  }

  /** The farms something was ever in store on. */
  farmsWithStock(tx: TxClient, tenantId: string): Promise<string[]> {
    return this.stock.farmIds(tx, tenantId);
  }

  private async feedOf(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    lowBelowDays: string,
    items: readonly { readonly category: string; readonly qtyOnHand: string }[],
  ): Promise<FeedStock> {
    const feed = items.filter((i) => i.category === 'FEED').map((i) => i.qtyOnHand);
    return feedStock({
      onHandKg: feed.length > 0 ? toFixedString(sum(feed), 3) : null,
      dailyUseKg: await this.batches.dailyFeedKg(tx, tenantId, farmId),
      lowBelowDays,
    });
  }

  async lots(ctx: RequestContext, itemId: string, farmId?: string): Promise<LotResponse[]> {
    const tenantId = this.tenant(ctx);
    const farmIds = farmsOf(ctx, farmId);
    return this.db.run(toDbContext(ctx), async (tx) => {
      if (!(await this.items.find(tx, tenantId, itemId))) throw new DomainError('NOT_FOUND');
      const lots = await this.stock.lots(tx, { tenantId, itemId, farmIds });
      return lots.map((l) => Object.assign(new LotResponse(), l));
    });
  }

  async expiring(ctx: RequestContext, query: ExpiringQuery): Promise<ExpiringLotResponse[]> {
    const tenantId = this.tenant(ctx);
    const today = dhakaDate(this.clock.now());
    const farmIds = farmsOf(ctx, query.farmId);
    const rules = await this.thresholds.rules();
    const { lots, until } = await this.db.run(toDbContext(ctx), async (tx) => {
      const place = { tenantId, farmId: query.farmId?.toLowerCase() ?? null, batch: null };
      const expiry = (await this.thresholds.at(tx, rules, place)).get('EXPIRY');
      if (!expiry) throw new Error('The catalog has no EXPIRY default');
      const last = today.addDays(query.withinDays ?? countOf(expiry, 'daysBefore'));
      return { until: last, lots: await this.stock.expiring(tx, { tenantId, farmIds, until: last }) };
    });
    return lots.map((l) =>
      Object.assign(new ExpiringLotResponse(), l, {
        daysLeft: today.daysUntil(l.expiryDate ? LocalDate.parse(l.expiryDate) : until),
      }),
    );
  }

  async movements(ctx: RequestContext, query: MovementsQuery): Promise<Page<MovementResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { itemId, from, to } = query;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), itemId, from, to };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.stock.movements(tx, filter, limit, after));
    const page = toPage(rows, limit, (m) => ({ key: m.movedOn, id: m.id }));
    return { ...page, items: page.items.map((m) => Object.assign(new MovementResponse(), m)) };
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
