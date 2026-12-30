import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { FEED_DAYS_WINDOW } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, sum, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { CatalogService } from '../../catalog';
import { FarmDirectoryService } from '../../farms';
import { farmsOf } from '../domain/farms-of';
import { feedStock, lasting } from '../domain/feed-stock';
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
import { StockRepository } from '../repositories/stock.repository';

/** The default of the EXPIRY alert (DomainModel §6). */
const EXPIRING_DAYS = 30;

/** What is in store (FR-INV-04, -05; wireframes M-46, M-47, M-51, W-24, W-27). */
@Injectable()
export class StockService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly stock: StockRepository,
    private readonly items: ItemsRepository,
    private readonly farms: FarmDirectoryService,
    private readonly batches: BatchLedgerService,
    private readonly catalog: CatalogService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(ctx: RequestContext, farm: string): Promise<StockResponse> {
    const tenantId = this.tenant(ctx);
    const farmId = farm.toLowerCase();
    farmsOf(ctx, farmId);
    const lowBelowDays = await this.catalog.lowFeedDays();
    return this.db.run(toDbContext(ctx), async (tx) => {
      if (!(await this.farms.liveFarmIds(tx, tenantId, [farmId])).has(farmId)) {
        throw new DomainError('NOT_FOUND');
      }
      const items = await this.stock.overview(tx, tenantId, farmId);
      const use = await this.stock.dailyUse(tx, tenantId, farmId, FEED_DAYS_WINDOW);
      const feed = items.filter((i) => i.category === 'FEED').map((i) => i.qtyOnHand);
      return Object.assign(new StockResponse(), {
        farmId,
        totalValue: toFixedString(sum(items.map((i) => i.value)), 2),
        feed: feedStock({
          onHandKg: feed.length > 0 ? toFixedString(sum(feed), 3) : null,
          dailyUseKg: await this.batches.dailyFeedKg(tx, tenantId, farmId),
          lowBelowDays,
        }),
        items: items.map((i) =>
          Object.assign(new StockItemResponse(), i, {
            ...lasting(i.qtyOnHand, use.get(i.itemId), lowBelowDays),
          }),
        ),
      });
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
    const until = today.addDays(query.withinDays ?? EXPIRING_DAYS);
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), until };
    const lots = await this.db.run(toDbContext(ctx), (tx) => this.stock.expiring(tx, filter));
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
