import { Injectable, type OnModuleInit } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { FarmDirectoryService } from '../../farms';
import { assertParentPlace, idIn, type Payload, SyncRegistryService } from '../../sync';
import { cancelReasonOf } from '../domain/cancel-action';
import { farmsOf } from '../domain/farms-of';
import { tenantOf } from '../domain/tenant-of';
import { CreatePaymentDto } from '../dto/payment.dto';
import { LedgerRepository } from '../repositories/ledger.repository';
import { PaymentsRepository } from '../repositories/payments.repository';
import { PaymentsService, paymentView } from '../services/payments.service';

/** Payments in the sync, with the rules of their service. */
@Injectable()
export class PaymentsSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly db: TenantPrismaService,
    private readonly payments: PaymentsService,
    private readonly rows: PaymentsRepository,
    private readonly ledger: LedgerRepository,
    private readonly farms: FarmDirectoryService,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'payment',
      table: 'payment',
      create: {
        capability: 'payment.manage',
        // Which debts it settled comes from the server.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId')));
          await this.assertPartyArrived(ctx, payload);
        },
        save: (ctx, id, payload) =>
          this.payments.create(ctx, validateDto(CreatePaymentDto, { ...payload, id })),
      },
      assertVisible: (ctx, id) => this.payments.assertVisible(ctx, id),
      action: {
        capability: 'payment.cancel',
        save: (ctx, id, payload) => this.payments.cancel(ctx, id, cancelReasonOf(payload)),
      },
    });
    this.registry.registerFeed({
      entity: 'payment',
      capability: 'finance.view',
      changes: async (tx, ctx, range) =>
        (await this.rows.changes(tx, range, farmsOf(ctx))).map(({ seq, payment }) => ({
          id: payment.id,
          seq,
          version: payment.version,
          row: paymentView(payment),
        })),
    });
  }

  /** A buyer or supplier made offline may still be on its way, so the payment is sent again. */
  private async assertPartyArrived(ctx: RequestContext, payload: Payload): Promise<void> {
    const id = idIn(payload, 'partyId');
    const type = payload['partyType'] === 'SUPPLIER' ? 'SUPPLIER' : 'BUYER';
    const found = await this.db.run(toDbContext(ctx), (tx) =>
      this.ledger.lockParty(tx, tenantOf(ctx), type, id),
    );
    if (!found) throw new DomainError('PARENT_MISSING', [{ field: 'partyId', issue: 'notFound' }]);
  }
}
