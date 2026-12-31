import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { BATCH_SCOPE_PORT, type BatchScopePort } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { onDevicesOf } from '../../batches';
import { FarmDirectoryService } from '../../farms';
import { assertParentPlace, idIn, omit, type Payload, SyncRegistryService } from '../../sync';
import { farmsOf } from '../domain/farms-of';
import { CreateBuyerDto, UpdateBuyerDto } from '../dto/buyer.dto';
import { CancelDto, CreatePaymentDto } from '../dto/payment.dto';
import { CreateSaleDto, type SaleResponse } from '../dto/sale.dto';
import { BuyersRepository } from '../repositories/buyers.repository';
import { PaymentsRepository } from '../repositories/payments.repository';
import { SalesRepository } from '../repositories/sales.repository';
import { BuyersService, buyerView } from '../services/buyers.service';
import { PaymentsService, paymentView } from '../services/payments.service';
import { SalesService, saleView, saleWarnings } from '../services/sales.service';

/** Buyers, sales and payments in the sync, with the rules of their services. */
@Injectable()
export class SalesSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly buyers: BuyersService,
    private readonly sales: SalesService,
    private readonly payments: PaymentsService,
    private readonly buyerRows: BuyersRepository,
    private readonly saleRows: SalesRepository,
    private readonly paymentRows: PaymentsRepository,
    private readonly farms: FarmDirectoryService,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registerBuyers();
    this.registerSales();
    this.registerPayments();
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
        save: (ctx, id, payload) => this.sales.cancel(ctx, id, reasonOf(payload)),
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

  private registerPayments(): void {
    this.registry.registerHandler({
      entity: 'payment',
      table: 'payment',
      create: {
        capability: 'payment.manage',
        // Which debts it settled comes from the server.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId')));
          await this.buyers.assertArrived(ctx, idIn(payload, 'partyId'), 'partyId');
        },
        save: (ctx, id, payload) =>
          this.payments.create(ctx, validateDto(CreatePaymentDto, { ...payload, id })),
      },
      assertVisible: (ctx, id) => this.payments.assertVisible(ctx, id),
      action: {
        capability: 'payment.cancel',
        save: (ctx, id, payload) => this.payments.cancel(ctx, id, reasonOf(payload)),
      },
    });
    this.registry.registerFeed({
      entity: 'payment',
      capability: 'finance.view',
      changes: async (tx, ctx, range) =>
        (await this.paymentRows.changes(tx, range, farmsOf(ctx))).map(({ seq, payment }) => ({
          id: payment.id,
          seq,
          version: payment.version,
          row: paymentView(payment),
        })),
    });
  }
}

/** The only action: `{ action: 'CANCEL', reason }`. */
function reasonOf(payload: Payload): string {
  if (payload['action'] !== 'CANCEL') {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
  }
  return validateDto(CancelDto, omit(payload, ['action'])).reason;
}
