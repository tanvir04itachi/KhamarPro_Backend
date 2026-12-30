import { Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { sum, toDecimal, toFixedString } from '../../../shared/money';
import { type Purpose } from '../domain/costing';
import { ItemsRepository } from '../repositories/items.repository';
import { StockRepository } from '../repositories/stock.repository';
import { StockAccountsService } from './stock-accounts.service';

export interface FeedItem {
  readonly name: string;
  readonly packSizeKg: string | null;
}

/** What a daily entry takes from the stock, for the module of the daily records (FR-INV-03). */
@Injectable()
export class FeedStockService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly items: ItemsRepository,
    private readonly stock: StockRepository,
    private readonly accounts: StockAccountsService,
  ) {}

  /** The feeds among the items of the tenant; other ids are missing from the map. */
  async feeds(
    tx: TxClient,
    tenantId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, FeedItem>> {
    if (ids.length === 0) return new Map();
    const items = await this.items.findMany(tx, tenantId, ids);
    return new Map(
      [...items]
        .filter(([, i]) => i.data.category === 'FEED')
        .map(([id, { data }]) => [id, { name: data.name, packSizeKg: data.packSizeKg }]),
    );
  }

  /** For the sync: an item made offline may still be on its way, so the entry is sent again. */
  async assertArrived(ctx: RequestContext, ids: readonly string[]): Promise<void> {
    const { tenantId } = ctx;
    if (ids.length === 0) return;
    const items = tenantId
      ? await this.db.run(toDbContext(ctx), (tx) => this.items.findMany(tx, tenantId, ids))
      : new Map<string, unknown>();
    const missing = ids.find((id) => !items.has(id));
    if (missing) {
      throw new DomainError('PARENT_MISSING', [{ field: 'itemId', issue: 'notFound', itemId: missing }]);
    }
  }

  /**
   * Makes the stock taken by an entry equal to `wantedKg`, whatever it took before: only the difference
   * moves. More than there is needs `override`, a reason (BR-03). The caller holds the lock of the batch
   * and settles its figures afterwards.
   */
  async use(
    tx: TxClient,
    entry: {
      readonly tenantId: string;
      readonly farmId: string;
      readonly batchId: string;
      readonly entryId: string;
      readonly recordDate: string;
      readonly wantedKg: ReadonlyMap<string, string>;
      readonly override: string | null;
      readonly userId: string;
      readonly now: Date;
    },
  ): Promise<void> {
    const { tenantId, farmId, batchId, entryId, wantedKg } = entry;
    const taken = await this.stock.takenBy(tx, tenantId, entryId);
    const changes = [...new Set([...wantedKg.keys(), ...taken.map((t) => t.itemId)])].flatMap((itemId) => {
      const before = sum(taken.filter((t) => t.itemId === itemId).map((t) => t.qty));
      const more = toDecimal(wantedKg.get(itemId) ?? 0).minus(before);
      return more.isZero() ? [] : [{ itemId, more }];
    });
    if (changes.length === 0) return;
    const purpose: Purpose = {
      type: 'CONSUME',
      refType: 'DAILY_RECORD',
      refId: entryId,
      batchId,
      movedOn: entry.recordDate,
      reason: null,
    };
    const where = {
      tenantId,
      farmId,
      itemIds: changes.map((c) => c.itemId),
      correctedRef: entryId,
      createdBy: entry.userId,
      createdAt: entry.now,
    };
    await this.accounts.change(tx, where, async (accounts) => {
      const used = await this.stock.takenBy(tx, tenantId, entryId);
      for (const { itemId, more } of changes) {
        const account = accounts.get(itemId);
        if (!account) throw new Error('The stock of an item was not opened');
        if (more.isNegative()) {
          const own = used.filter((t) => t.itemId === itemId);
          account.giveBack(purpose, own, toFixedString(more.negated(), 3));
          continue;
        }
        const { available } = account;
        const short = more.minus(toDecimal(available));
        if (short.greaterThan(0) && entry.override === null) {
          throw new DomainError('INSUFFICIENT_STOCK', [
            { field: 'feed', issue: 'notEnough', itemId, available, missing: toFixedString(short, 3) },
          ]);
        }
        const reason = short.greaterThan(0) ? entry.override : null;
        account.consume({ ...purpose, reason }, toFixedString(more, 3));
      }
    });
  }

  /** Whether an entry still counts feed that was not in stock. */
  isShort(tx: TxClient, tenantId: string, entryId: string): Promise<boolean> {
    return this.stock.withoutStock(tx, tenantId, entryId);
  }
}
