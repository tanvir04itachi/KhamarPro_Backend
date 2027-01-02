import { Inject, Injectable } from '@nestjs/common';
import { type WarningCode } from '@khamarpro/shared';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { WITHDRAWAL_PRODUCTS } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate, toDecimal, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchRow, batchScopeOf, inBatchScope } from '../../batches';
import { BuybackService } from '../../dealer';
import { WithdrawalService } from '../../health';
import { assertProductFits, isAnimal, mainProduct, type SaleData, toSaleData } from '../domain/sale.rules';
import { type PaidWith, SettlementService, tenantOf } from '../../payments';
import { decideWithdrawal, NOT_CONCERNED, type WithdrawalDecision } from '../domain/withdrawal-check';
import {
  type CreateSaleDto,
  type ListSalesQuery,
  SaleDeductionResponse,
  type SalePreflightDto,
  type SalePreflightResponse,
  SaleResponse,
  SavedSaleResponse,
} from '../dto/sale.dto';
import { BuyersRepository } from '../repositories/buyers.repository';
import { type SaleRow, SalesRepository } from '../repositories/sales.repository';
import { WithdrawalAlertService } from './withdrawal-alert.service';

/** Class instances: @FinanceField() is read from the class. */
function fill<T extends SaleResponse>(view: T, s: SaleRow): T {
  return Object.assign(view, {
    id: s.id,
    farmId: s.farmId,
    batchId: s.batchId,
    buyerName: s.buyerName,
    ...s.data,
    dealerEntryId: s.dealerEntryId,
    deductions: s.data.deductions.map((d) => Object.assign(new SaleDeductionResponse(), d)),
    paid: s.paid,
    due: s.due,
    ...s.withdrawal,
    cancelledAt: s.cancelledAt?.toISOString() ?? null,
    cancelledBy: s.cancelledBy,
    cancelReason: s.cancelReason,
    version: s.version,
    createdBy: s.createdBy,
    createdAt: s.createdAt.toISOString(),
  });
}

export const saleView = (s: SaleRow): SaleResponse => fill(new SaleResponse(), s);

/** Sold although a medicine has no approved withdrawal period (AC-24). */
export const saleWarnings = (sale: SaleResponse): WarningCode[] =>
  sale.withdrawalUnverifiedConfirmed ? ['WITHDRAWAL_NOT_VERIFIED'] : [];

/** Sales and harvests of a batch (FR-SAL-01..04, -07, -12; wireframes M-81..M-83, W-39). */
@Injectable()
export class SalesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly sales: SalesRepository,
    private readonly buyers: BuyersRepository,
    private readonly settlement: SettlementService,
    private readonly ledger: BatchLedgerService,
    private readonly withdrawals: WithdrawalService,
    private readonly alerts: WithdrawalAlertService,
    private readonly buybacks: BuybackService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListSalesQuery): Promise<Page<SaleResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { batchId, buyerId, from, to } = query;
    const inScope = inBatchScope(batchScopeOf(ctx.farmAccess, query.farmId?.toLowerCase()));
    const filter = { tenantId, inScope, batchId, buyerId, from, to };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.sales.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (s) => ({ key: s.data.saleDate, id: s.id }));
    return { ...page, items: page.items.map(saleView) };
  }

  async get(ctx: RequestContext, id: string): Promise<SaleResponse> {
    const tenantId = tenantOf(ctx);
    return saleView(await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id)));
  }

  /** What would keep a sale from being saved, before the form is filled in (M-82). */
  async preflight(
    ctx: RequestContext,
    batchId: string,
    dto: SalePreflightDto,
  ): Promise<SalePreflightResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, batchId);
      this.ledger.assertRecordable(batch, now);
      const productType = dto.productType ?? mainProduct(batch.speciesGroup);
      assertProductFits(productType, batch.speciesGroup);
      const saleDate = dto.saleDate ?? dhakaDate(now).toString();
      const day = { date: saleDate, field: 'saleDate', clientCreatedAt: null };
      await this.ledger.assertDay(tx, ctx, tenantId, batch, day, now);
      const { population } = await this.ledger.figures(tx, tenantId, batch);
      const leaving = isAnimal(productType) ? dto.qtyUnits : 0;
      const status = WITHDRAWAL_PRODUCTS.includes(productType)
        ? await this.withdrawals.on(tx, tenantId, batchId, LocalDate.parse(saleDate))
        : null;
      if (status?.blocked) await this.alerts.request(tx, tenantId, batchId, saleDate);
      return {
        batchId,
        saleDate,
        productType,
        population,
        populationAfter: leaving === undefined ? null : Math.max(0, population - leaving),
        populationExceeded: (leaving ?? 0) > population,
        withdrawal: status && {
          blocked: status.blocked,
          blockedUntil: status.blockedUntil,
          needsVetConfirmation: status.needsVetConfirmation,
          unverifiedUntil: status.unverifiedUntil,
          products: status.products,
        },
        mayOverride: ctx.capabilities.has('sale.override_withdrawal'),
      };
    });
  }

  /** Sale, the money received with it and the figures of the batch, all or nothing. */
  async create(ctx: RequestContext, batchId: string, dto: CreateSaleDto): Promise<SavedSaleResponse> {
    try {
      return await createOnce(() => this.save(ctx, batchId, dto));
    } catch (error) {
      if (isRefusedForWithdrawal(error)) {
        await this.alerts.requestApart(tenantOf(ctx), batchId, dto.saleDate);
      }
      throw error;
    }
  }

  /** Written down wrongly: the animals are back in the batch and nothing is owed. The sale stays visible. */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<SavedSaleResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { batchId, data } = await this.visible(tx, ctx, tenantId, id);
      const batch = await this.ledger.lock(tx, tenantId, batchId);
      await this.buyers.getForUpdate(tx, tenantId, data.buyerId);
      const sale = await this.visible(tx, ctx, tenantId, id);
      if (!sale.cancelledAt) {
        this.ledger.assertRecordable(batch, now);
        const by = { cancelledAt: now, cancelledBy: ctx.userId, cancelReason: reason.trim() };
        await this.settlement.release(tx, { tenantId, partyType: 'BUYER', debtId: id }, by);
        await this.sales.cancel(tx, id, by);
        if (sale.dealerEntryId) {
          const { cancelReason: reason, cancelledBy: userId } = by;
          const line = { farmerTenantId: tenantId, entryId: sale.dealerEntryId, reason, userId, now };
          await this.buybacks.saleCancelled(tx, line);
        }
        if (isAnimal(data.productType)) await this.ledger.settle(tx, tenantId, batch);
      }
      return this.saved(tx, tenantId, batch, id);
    });
  }

  /** For the sync: throws when the member may not see it. */
  async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    await this.get(ctx, id);
  }

  /** Lock order: batch, buyer, account with the dealer, figures. */
  private async save(ctx: RequestContext, batchId: string, dto: CreateSaleDto): Promise<SavedSaleResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = toSaleData(dto);
    const received = receivedWith(dto, data);
    const clientCreatedAt = dto.clientCreatedAt === undefined ? null : new Date(dto.clientCreatedAt);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.lock(tx, tenantId, batchId);
      const existing = await this.sales.find(tx, tenantId, id);
      if (existing) {
        await this.assertSame(tx, tenantId, existing, { batchId, data, received });
        if (dto.dealerEntryId && dto.dealerEntryId.toLowerCase() !== existing.dealerEntryId) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        return this.saved(tx, tenantId, batch, id);
      }
      this.ledger.assertRecordable(batch, now);
      assertProductFits(data.productType, batch.speciesGroup);
      const day = { date: data.saleDate, field: 'saleDate', clientCreatedAt };
      await this.ledger.assertDay(tx, ctx, tenantId, batch, day, now);
      if (!(await this.buyers.getForUpdate(tx, tenantId, data.buyerId))) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'buyerId', issue: 'notFound' }]);
      }
      if (isAnimal(data.productType)) await this.assertEnough(tx, tenantId, batch, data.qtyUnits ?? 0);
      const withdrawal = await this.checkWithdrawal(tx, ctx, tenantId, batchId, data, dto);
      const dealerEntryId = await this.buyback(tx, ctx, tenantId, batchId, data, dto, now);
      const { farmId } = batch;
      const by = { tenantId, farmId, createdBy: ctx.userId, createdAt: now };
      const deductionIds = data.deductions.map(() => uuid7(now.getTime()));
      const sale = { ...by, id, batchId, data, dealerEntryId, withdrawal, clientCreatedAt };
      await this.sales.create(tx, sale, deductionIds);
      const { buyerId: partyId, netAmount: amount, saleDate } = data;
      const debt = { ...by, partyType: 'BUYER', partyId, debtId: id, amount, date: saleDate } as const;
      await this.settlement.settleNew(tx, debt, received);
      if (isAnimal(data.productType)) await this.ledger.settle(tx, tenantId, batch);
      return this.saved(tx, tenantId, batch, id);
    });
  }

  /** Sold back to the dealer: the line of their account behind the sale. */
  private async buyback(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    batchId: string,
    data: SaleData,
    dto: CreateSaleDto,
    now: Date,
  ): Promise<string | null> {
    const { dealerLinkId: linkId, saleDate, netAmount, qtyUnits, pricingUnit, unitPrice } = data;
    if (!linkId) return null;
    const { settlementWeightKg: weightKg, grossAmount, deductions } = data;
    return this.buybacks.record(tx, {
      farmerTenantId: tenantId,
      linkId,
      batchId,
      saleDate,
      netAmount,
      details: { qtyUnits, weightKg, pricingUnit, unitPrice, grossAmount, deductions },
      dealerEntryId: dto.dealerEntryId?.toLowerCase() ?? dto.dealerEntryId,
      userId: ctx.userId,
      now,
    });
  }

  private async assertEnough(tx: TxClient, tenantId: string, batch: BatchRow, qty: number): Promise<void> {
    const { population } = await this.ledger.figures(tx, tenantId, batch);
    if (qty > population) {
      throw new DomainError('POPULATION_EXCEEDED', [{ field: 'qtyUnits', issue: 'max', limit: population }]);
    }
  }

  private async checkWithdrawal(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    batchId: string,
    data: SaleData,
    dto: CreateSaleDto,
  ): Promise<WithdrawalDecision> {
    if (!WITHDRAWAL_PRODUCTS.includes(data.productType)) return NOT_CONCERNED;
    const status = await this.withdrawals.on(tx, tenantId, batchId, LocalDate.parse(data.saleDate));
    return decideWithdrawal(status, {
      userId: ctx.userId,
      mayOverride: ctx.capabilities.has('sale.override_withdrawal'),
      overrideReason: dto.withdrawalOverride?.reason.trim() ?? null,
      confirmed: dto.withdrawalUnverifiedConfirmed === true,
    });
  }

  private async assertSame(
    tx: TxClient,
    tenantId: string,
    existing: SaleRow,
    sent: { readonly batchId: string; readonly data: SaleData; readonly received: PaidWith | null },
  ): Promise<void> {
    const payment = await this.settlement.madeWith(tx, tenantId, 'BUYER', existing.id);
    const received = payment && {
      amount: payment.data.amount,
      method: payment.data.method,
      reference: payment.data.reference,
    };
    const saved = { batchId: existing.batchId, data: existing.data, received };
    if (!sameContent(saved, sent)) {
      throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
    }
  }

  private async visible(tx: TxClient, ctx: RequestContext, tenantId: string, id: string): Promise<SaleRow> {
    const sale = await this.sales.find(tx, tenantId, id);
    assertCanSeePlace(ctx.farmAccess, sale);
    if (!sale) throw new DomainError('NOT_FOUND');
    return sale;
  }

  private async saved(
    tx: TxClient,
    tenantId: string,
    batch: BatchRow,
    id: string,
  ): Promise<SavedSaleResponse> {
    const sale = await this.sales.find(tx, tenantId, id);
    if (!sale) throw new DomainError('NOT_FOUND');
    const { population } = await this.ledger.figures(tx, tenantId, batch);
    return Object.assign(fill(new SavedSaleResponse(), sale), { populationAfter: population });
  }
}

function receivedWith(dto: CreateSaleDto, data: SaleData): PaidWith | null {
  const received = dto.paymentReceived;
  const isBuyback = data.channel === 'DEALER_BUYBACK';
  if (dto.dealerEntryId && !isBuyback) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'dealerEntryId', issue: 'otherChannel' }]);
  }
  if (received && isBuyback) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'paymentReceived', issue: 'takesOffCredit' }]);
  }
  // No money moves: the whole amount takes off what the farm owes the dealer.
  if (isBuyback) return { amount: data.netAmount, method: 'DEALER_OFFSET', reference: null };
  if (!received) return null;
  if (toDecimal(received.amount).greaterThan(toDecimal(data.netAmount))) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'paymentReceived.amount', issue: 'moreThanNet' }]);
  }
  return {
    amount: toFixedString(received.amount, 2),
    method: received.method,
    reference: received.reference?.trim() || null,
  };
}

/** Also when somebody tried an override that is not theirs to give. */
const isRefusedForWithdrawal = (error: unknown): boolean =>
  error instanceof DomainError &&
  (error.code === 'WITHDRAWAL_PERIOD_ACTIVE' ||
    error.details.some((d) => d.field === 'withdrawalOverride' && d.issue === 'capability'));
