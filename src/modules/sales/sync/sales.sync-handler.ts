import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { BATCH_SCOPE_PORT, type BatchScopePort } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { onDevicesOf } from '../../batches';
import { cancelReasonOf } from '../../payments';
import { assertParentPlace, idIn, omit, SyncRegistryService } from '../../sync';
import { CreateBuyerDto, UpdateBuyerDto } from '../dto/buyer.dto';
import { CreateSaleDto, type SaleResponse } from '../dto/sale.dto';
import { BuyersRepository } from '../repositories/buyers.repository';
import { SalesRepository } from '../repositories/sales.repository';
import { BuyersService, buyerView } from '../services/buyers.service';
import { SalesService, saleView, saleWarnings } from '../services/sales.service';

/** Buyers and sales in the sync, with the rules of their services. */
@Injectable()
export class SalesSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly buyers: BuyersService,
    private readonly sales: SalesService,
    private readonly buyerRows: BuyersRepository,
    private readonly saleRows: SalesRepository,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registerBuyers();
    this.registerSales();
  }

  private registerBuyers(): void {
    this.registry.registerHandler({
      entity: 'buyer',
      table: 'buyer',
      create: {
        capability: 'sale.create',
        returnsRow: false,
        assertParent: () => Promise.resolve(),
        save: (ctx, id, payload) => this.buyers.create(ctx, validateDto(CreateBuyerDto, { ...payload, id })),
      },
      edit: {
        capability: 'sale.create',
        fixed: ['id', 'version'],
        remarks: [],
        read: (ctx, id) => this.buyers.get(ctx, id),
        write: (ctx, id, changes, version) =>
          this.buyers.update(ctx, id, validateDto(UpdateBuyerDto, changes), version),
      },
    });
    this.registry.registerFeed({
      entity: 'buyer',
      capability: 'sale.view',
      changes: async (tx, _ctx, range) =>
        (await this.buyerRows.changes(tx, range)).map(({ seq, buyer }) => ({
          id: buyer.id,
          seq,
          version: buyer.version,
          row: buyerView(buyer),
        })),
    });
  }

  private registerSales(): void {
    this.registry.registerHandler({
      entity: 'sale',
      table: 'sale',
      create: {
        capability: 'sale.create',
        // The amounts and what an advance settled come from the server.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'batchId', await this.batches.placeOfBatch(ctx, idIn(payload, 'batchId')));
          await this.buyers.assertArrived(ctx, idIn(payload, 'buyerId'), 'buyerId');
        },
        save: (ctx, id, payload) =>
          this.sales.create(
            ctx,
            idIn(payload, 'batchId'),
            validateDto(CreateSaleDto, { ...omit(payload, ['batchId']), id }),
          ),
      },
      assertVisible: (ctx, id) => this.sales.assertVisible(ctx, id),
      action: {
        capability: 'sale.cancel',
        save: (ctx, id, payload) => this.sales.cancel(ctx, id, cancelReasonOf(payload)),
      },
      review: (saved) => ({ status: 'APPLIED', warnings: saleWarnings(saved as unknown as SaleResponse) }),
    });
    this.registry.registerFeed({
      entity: 'sale',
      capability: 'sale.view',
      changes: async (tx, ctx, range) =>
        (await this.saleRows.changes(tx, range, onDevicesOf(ctx, this.clock.now()))).map(({ seq, sale }) => ({
          id: sale.id,
          seq,
          version: sale.version,
          row: saleView(sale),
        })),
    });
  }
}
