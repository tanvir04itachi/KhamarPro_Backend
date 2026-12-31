import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { assertParts, type Part, spread } from '../domain/allocation';
import { farmsOf } from '../domain/farms-of';
import { tenantOf } from '../domain/tenant-of';
import {
  type CreatePaymentDto,
  type ListPaymentsQuery,
  PaymentPartResponse,
  PaymentResponse,
} from '../dto/payment.dto';
import { BuyersRepository } from '../repositories/buyers.repository';
import { LedgerRepository } from '../repositories/ledger.repository';
import { type PaymentData, type PaymentRow, PaymentsRepository } from '../repositories/payments.repository';
import { SettlementService } from './settlement.service';

/** A class instance: @FinanceField() is read from the class. */
export function paymentView(p: PaymentRow): PaymentResponse {
  const { buyerId, ...data } = p.data;
  return Object.assign(new PaymentResponse(), {
    id: p.id,
    ...data,
    partyId: buyerId,
    partyName: p.partyName,
    unallocated: p.unallocated,
    allocations: p.parts.map((part) => Object.assign(new PaymentPartResponse(), part)),
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelledBy: p.cancelledBy,
    cancelReason: p.cancelReason,
    version: p.version,
    createdBy: p.createdBy,
    createdAt: p.createdAt.toISOString(),
  });
}

/** Money buyers pay and what it settles (FR-SAL-06; wireframes M-86, W-42). */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly payments: PaymentsRepository,
    private readonly buyers: BuyersRepository,
    private readonly ledger: LedgerRepository,
    private readonly settlement: SettlementService,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListPaymentsQuery): Promise<Page<PaymentResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { buyerId, from, to } = query;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), buyerId, from, to };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.payments.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (p) => ({ key: p.data.paidOn, id: p.id }));
    return { ...page, items: page.items.map(paymentView) };
  }

  async get(ctx: RequestContext, id: string): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    return paymentView(await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id)));
  }

  /** Without allocations it settles the oldest debts first; the rest is an advance for the next sale. */
  async create(ctx: RequestContext, dto: CreatePaymentDto): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const farmId = dto.farmId.toLowerCase();
    const buyerId = dto.partyId.toLowerCase();
    assertCanSeePlace(ctx.farmAccess, { farmId, unitId: null });
    if (LocalDate.parse(dto.paidOn).isAfter(dhakaDate(now))) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'paidOn', issue: 'inFuture' }]);
    }
    const data: PaymentData = {
      farmId,
      partyType: dto.partyType,
      buyerId,
      direction: dto.direction,
      amount: toFixedString(dto.amount, 2),
      method: dto.method,
      reference: dto.reference?.trim() || null,
      paidOn: dto.paidOn,
      saleId: null,
    };
    const wanted = dto.allocations?.map((a) => ({
      saleId: a.saleId?.toLowerCase() ?? null,
      amount: toFixedString(a.amount, 2),
    }));
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        if (!(await this.farms.lockFarm(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
        const buyer = await this.buyers.getForUpdate(tx, tenantId, buyerId);
        const existing = await this.payments.find(tx, tenantId, id);
        if (existing) {
          const sameParts = !wanted || sameContent(byDebt(existing.firstParts), byDebt(wanted));
          if (!sameContent(existing.data, data) || !sameParts) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return paymentView(existing);
        }
        if (!buyer) throw new DomainError('VALIDATION_FAILED', [{ field: 'partyId', issue: 'notFound' }]);
        const debts = await this.payments.openSales(tx, tenantId, buyerId, farmId);
        // The opening balance belongs to no farm: only who sees all of them settles it.
        if (ctx.farmAccess.all) {
          const due = (await this.ledger.openingDues(tx, tenantId, buyerId)).get(buyerId);
          if (due) debts.unshift({ saleId: null, due });
        }
        if (wanted) assertParts(data.amount, wanted, debts);
        await this.payments.create(tx, { id, tenantId, data, createdBy: ctx.userId, createdAt: now });
        await this.settlement.allocate(tx, tenantId, id, wanted ?? spread(data.amount, debts), now);
        return this.view(tx, tenantId, id);
      }),
    );
  }

  /** Written down by mistake. What it settled is owed again; also after the batch was closed. */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { buyerId } = (await this.visible(tx, ctx, tenantId, id)).data;
      if (buyerId) await this.buyers.getForUpdate(tx, tenantId, buyerId);
      const payment = await this.visible(tx, ctx, tenantId, id);
      if (!payment.cancelledAt) {
        const by = { cancelledAt: now, cancelledBy: ctx.userId, cancelReason: reason.trim() };
        await this.settlement.cancelPayment(tx, tenantId, payment, by);
      }
      return this.view(tx, tenantId, id);
    });
  }

  /** For the sync: throws when the member may not see it. */
  async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    await this.get(ctx, id);
  }

  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    id: string,
  ): Promise<PaymentRow> {
    const payment = await this.payments.find(tx, tenantId, id);
    assertCanSeePlace(ctx.farmAccess, payment && { farmId: payment.data.farmId, unitId: null });
    if (!payment) throw new DomainError('NOT_FOUND');
    return payment;
  }

  private async view(tx: TxClient, tenantId: string, id: string): Promise<PaymentResponse> {
    const payment = await this.payments.find(tx, tenantId, id);
    if (!payment) throw new DomainError('NOT_FOUND');
    return paymentView(payment);
  }
}

const byDebt = (parts: readonly Part[]): Record<string, string> =>
  Object.fromEntries(parts.map((p) => [p.saleId ?? 'OPENING', p.amount]));
