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
import { DEBT_FIELD, DIRECTION_OF } from '../domain/party';
import { tenantOf } from '../domain/tenant-of';
import {
  type CreatePaymentDto,
  type ListPaymentsQuery,
  PaymentPartResponse,
  PaymentResponse,
} from '../dto/payment.dto';
import { LedgerRepository } from '../repositories/ledger.repository';
import { type PaymentData, type PaymentRow, PaymentsRepository } from '../repositories/payments.repository';
import { SettlementService } from './settlement.service';

/** A class instance: @FinanceField() is read from the class. */
export function paymentView(p: PaymentRow): PaymentResponse {
  const { debtId, ...data } = p.data;
  const debt = (id: string | null) => ({ saleId: null, purchaseId: null, [DEBT_FIELD[data.partyType]]: id });
  return Object.assign(new PaymentResponse(), {
    id: p.id,
    ...data,
    ...debt(debtId),
    partyName: p.partyName,
    unallocated: p.unallocated,
    allocations: p.parts.map((part) =>
      Object.assign(new PaymentPartResponse(), { ...debt(part.debtId), amount: part.amount }),
    ),
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelledBy: p.cancelledBy,
    cancelReason: p.cancelReason,
    version: p.version,
    createdBy: p.createdBy,
    createdAt: p.createdAt.toISOString(),
  });
}

/** Money of buyers and to suppliers, and what it settles (FR-SAL-06, FR-FIN-04, -08; wireframes M-86, W-42). */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly payments: PaymentsRepository,
    private readonly ledger: LedgerRepository,
    private readonly settlement: SettlementService,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListPaymentsQuery): Promise<Page<PaymentResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { buyerId, supplierId, from, to } = query;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), buyerId, supplierId, from, to };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.payments.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (p) => ({ key: p.data.paidOn, id: p.id }));
    return { ...page, items: page.items.map(paymentView) };
  }

  async get(ctx: RequestContext, id: string): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    return paymentView(await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id)));
  }

  /** Without allocations it settles the oldest debts first; the rest is an advance. */
  async create(ctx: RequestContext, dto: CreatePaymentDto): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const farmId = dto.farmId.toLowerCase();
    const { partyType } = dto;
    const partyId = dto.partyId.toLowerCase();
    assertCanSeePlace(ctx.farmAccess, { farmId, unitId: null });
    if (LocalDate.parse(dto.paidOn).isAfter(dhakaDate(now))) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'paidOn', issue: 'inFuture' }]);
    }
    if (dto.direction !== DIRECTION_OF[partyType]) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'direction', issue: 'doesNotFitParty' }]);
    }
    const data: PaymentData = {
      farmId,
      partyType,
      partyId,
      direction: dto.direction,
      amount: toFixedString(dto.amount, 2),
      method: dto.method,
      reference: dto.reference?.trim() || null,
      paidOn: dto.paidOn,
      debtId: null,
    };
    const wanted = wantedParts(dto);
    const account = { tenantId, partyType, partyId, farmId };
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        if (!(await this.farms.lockFarm(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
        const known = await this.ledger.lockParty(tx, tenantId, partyType, partyId);
        const existing = await this.payments.find(tx, tenantId, id);
        if (existing) {
          const sameParts = !wanted || sameContent(byDebt(existing.firstParts), byDebt(wanted));
          if (!sameContent(existing.data, data) || !sameParts) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return paymentView(existing);
        }
        if (!known) throw new DomainError('VALIDATION_FAILED', [{ field: 'partyId', issue: 'notFound' }]);
        const debts = await this.payments.openDebts(tx, account);
        // The opening balance belongs to no farm: only who sees all of them settles it.
        if (ctx.farmAccess.all) {
          const due = (await this.ledger.openingDues(tx, account)).get(partyId);
          if (due) debts.unshift({ debtId: null, due });
        }
        if (wanted) assertParts(data.amount, wanted, debts, DEBT_FIELD[partyType]);
        await this.payments.create(tx, { id, tenantId, data, createdBy: ctx.userId, createdAt: now });
        const payment = { tenantId, id, partyType };
        await this.settlement.allocate(tx, payment, wanted ?? spread(data.amount, debts), now);
        return this.view(tx, tenantId, id);
      }),
    );
  }

  /** Written down by mistake. What it settled is owed again; also after the batch was closed. */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<PaymentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { partyType, partyId } = (await this.visible(tx, ctx, tenantId, id)).data;
      await this.ledger.lockParty(tx, tenantId, partyType, partyId);
      const payment = await this.visible(tx, ctx, tenantId, id);
      if (payment.data.method === 'DEALER_OFFSET') {
        // It belongs to a line of the dealer's account; cancelling the sale undoes both.
        throw new DomainError('VALIDATION_FAILED', [{ field: 'id', issue: 'cancelTheSale' }]);
      }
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
  Object.fromEntries(parts.map((p) => [p.debtId ?? 'OPENING', p.amount]));

/** The parts a member chose. Buyers owe for sales, suppliers are owed for purchases. */
function wantedParts(dto: CreatePaymentDto): Part[] | undefined {
  const own = DEBT_FIELD[dto.partyType];
  const other = own === 'saleId' ? 'purchaseId' : 'saleId';
  return dto.allocations?.map((a, i) => {
    if (a[other]) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: `allocations.${i}.${other}`, issue: 'doesNotFitParty' },
      ]);
    }
    return { debtId: a[own]?.toLowerCase() ?? null, amount: toFixedString(a.amount, 2) };
  });
}
