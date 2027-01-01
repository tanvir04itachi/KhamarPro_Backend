import { Injectable, type OnModuleInit } from '@nestjs/common';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { validateDto } from '../../../common/validation/validate-dto';
import { FarmDirectoryService } from '../../farms';
import { cancelReasonOf } from '../../payments';
import { assertParentPlace, type FeedChange, type FeedRange, idIn, SyncRegistryService } from '../../sync';
import { farmsOf } from '../domain/farms-of';
import { CreateAdjustmentDto } from '../dto/adjustment.dto';
import { CreateItemDto, UpdateItemDto } from '../dto/item.dto';
import { CreatePurchaseDto } from '../dto/purchase.dto';
import { BalanceResponse, LotResponse, MovementResponse } from '../dto/stock.dto';
import { AdjustmentsRepository } from '../repositories/adjustments.repository';
import { ItemsRepository } from '../repositories/items.repository';
import { PurchasesRepository } from '../repositories/purchases.repository';
import { type Change, StockRepository } from '../repositories/stock.repository';
import { AdjustmentsService, adjustmentView } from '../services/adjustments.service';
import { FeedStockService } from '../services/feed-stock.service';
import { ItemsService, itemView } from '../services/items.service';
import { PurchasesService, purchaseView } from '../services/purchases.service';

/** Items, purchases and adjustments go both ways; lots, movements and balances only come down (SyncProtocol §3). */
@Injectable()
export class InventorySyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly items: ItemsService,
    private readonly purchases: PurchasesService,
    private readonly adjustments: AdjustmentsService,
    private readonly feedStock: FeedStockService,
    private readonly farms: FarmDirectoryService,
    private readonly itemRows: ItemsRepository,
    private readonly purchaseRows: PurchasesRepository,
    private readonly adjustmentRows: AdjustmentsRepository,
    private readonly stock: StockRepository,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'inventory_item',
      table: 'inventory_item',
      create: {
        capability: 'stock.manage',
        returnsRow: false,
        assertParent: () => Promise.resolve(),
        save: (ctx, id, payload) => this.items.create(ctx, validateDto(CreateItemDto, { ...payload, id })),
      },
      edit: {
        capability: 'stock.manage',
        fixed: ['id', 'version'],
        remarks: [],
        columns: { unit: ['base_unit'] },
        read: (ctx, id) => this.items.get(ctx, id),
        write: (ctx, id, changes, version) =>
          this.items.update(ctx, id, validateDto(UpdateItemDto, changes), version),
      },
    });
    this.registry.registerFeed({
      entity: 'inventory_item',
      capability: 'stock.view',
      changes: async (tx, _ctx, range) =>
        (await this.itemRows.changes(tx, range)).map(({ seq, item }) => ({
          id: item.id,
          seq,
          version: item.version,
          row: itemView(item),
        })),
    });
    this.registry.registerHandler({
      entity: 'purchase',
      table: 'purchase',
      create: {
        capability: 'stock.manage',
        returnsRow: false,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId')));
          const dto = validateDto(CreatePurchaseDto, payload);
          const itemIds = dto.lines.map((l) => l.itemId.toLowerCase());
          await this.purchases.assertArrived(ctx, itemIds, dto.supplierId);
        },
        save: (ctx, id, payload) =>
          this.purchases.create(ctx, validateDto(CreatePurchaseDto, { ...payload, id })),
      },
      assertVisible: (ctx, id) => this.purchases.assertVisible(ctx, id),
      action: {
        capability: 'purchase.cancel',
        save: (ctx, id, payload) => this.purchases.cancel(ctx, id, cancelReasonOf(payload)),
      },
    });
    this.registry.registerFeed({
      entity: 'purchase',
      capability: 'supplier.view',
      changes: async (tx, ctx, range) =>
        (await this.purchaseRows.changes(tx, range, farmsOf(ctx))).map(({ seq, purchase }) => ({
          id: purchase.id,
          seq,
          version: purchase.version,
          row: purchaseView(purchase),
        })),
    });
    this.registry.registerHandler({
      entity: 'stock_adjustment',
      table: 'stock_adjustment',
      create: {
        capability: 'stock.manage',
        returnsRow: false,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId')));
          await this.feedStock.assertArrived(ctx, [idIn(payload, 'itemId')]);
        },
        save: (ctx, id, payload) =>
          this.adjustments.create(ctx, validateDto(CreateAdjustmentDto, { ...payload, id })),
      },
    });
    this.registry.registerFeed({
      entity: 'stock_adjustment',
      capability: 'stock.view',
      changes: async (tx, ctx, range) =>
        (await this.adjustmentRows.changes(tx, range, farmsOf(ctx))).map(({ seq, adjustment }) => ({
          id: adjustment.id,
          seq,
          version: adjustment.version,
          row: adjustmentView(adjustment),
        })),
    });
    this.feed('stock_lot', LotResponse, (tx, range, farms) => this.stock.lotChanges(tx, range, farms));
    this.feed('stock_movement', MovementResponse, (tx, range, farms) =>
      this.stock.movementChanges(tx, range, farms),
    );
    this.feed('stock_balance', BalanceResponse, (tx, range, farms) =>
      this.stock.balanceChanges(tx, range, farms),
    );
  }

  /** Rows as class instances: @FinanceField() is read from the class. */
  private feed(
    entity: 'stock_lot' | 'stock_movement' | 'stock_balance',
    Row: new () => object,
    read: (tx: TxClient, range: FeedRange, farmIds: readonly string[] | null) => Promise<Change<object>[]>,
  ): void {
    this.registry.registerFeed({
      entity,
      capability: 'stock.view',
      changes: async (tx: TxClient, ctx: RequestContext, range: FeedRange): Promise<FeedChange[]> =>
        (await read(tx, range, farmsOf(ctx))).map(({ data, ...change }) => ({
          ...change,
          row: Object.assign(new Row(), data),
        })),
    });
  }
}
