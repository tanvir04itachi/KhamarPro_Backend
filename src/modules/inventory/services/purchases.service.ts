import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { creditMarkup, creditMarkupPct } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { SettlementService } from '../../payments';
import { SupplierDirectoryService } from '../../suppliers';
import { farmsOf } from '../domain/farms-of';
import { asWritten, stockOfLines, toPurchaseData, unpaid } from '../domain/purchase.rules';
import {
  type CreatePurchaseDto,
  type ListPurchasesQuery,
  PurchaseLineResponse,
  PurchaseResponse,
} from '../dto/purchase.dto';
import { ItemsRepository } from '../repositories/items.repository';
import { type PurchaseRow, PurchasesRepository } from '../repositories/purchases.repository';
import { StockRepository } from '../repositories/stock.repository';
import { StockAccountsService } from './stock-accounts.service';

/** Bills of suppliers; saving one fills the stock (FR-INV-02, -13, FR-FIN-04; wireframes M-48, W-26). */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly purchases: PurchasesRepository,
    private readonly items: ItemsRepository,
    private readonly stock: StockRepository,
    private readonly accounts: StockAccountsService,
    private readonly farms: FarmDirectoryService,
    private readonly suppliers: SupplierDirectoryService,
    private readonly settlement: SettlementService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListPurchasesQuery): Promise<Page<PurchaseResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { supplierId, from, to } = query;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), supplierId, from, to };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.purchases.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (p) => ({ key: p.data.purchaseDate, id: p.id }));
    return { ...page, items: page.items.map(purchaseView) };
  }

  async get(ctx: RequestContext, id: string): Promise<PurchaseResponse> {
    const tenantId = this.tenant(ctx);
    return purchaseView(await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id)));
  }

  /** Bill, lots, movements and balances in one transaction. */
  async create(ctx: RequestContext, dto: CreatePurchaseDto): Promise<PurchaseResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    assertCanSeePlace(ctx.farmAccess, { farmId: dto.farmId, unitId: null });
    const data = toPurchaseData(dto, dhakaDate(now));
    const { farmId } = data;
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        if (!(await this.farms.lockFarm(tx, tenantId, farmId))) throw new DomainError('NOT_FOUND');
        const existing = await this.purchases.find(tx, tenantId, id);
        if (existing) {
          const paidWith = await this.settlement.madeWith(tx, tenantId, 'SUPPLIER', id);
          if (!sameContent(asWritten(existing.data, paidWith?.data.amount ?? '0.00'), data)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return purchaseView(existing);
        }
        if (!(await this.settlement.lockParty(tx, tenantId, 'SUPPLIER', data.supplierId))) {
          throw new DomainError('VALIDATION_FAILED', [{ field: 'supplierId', issue: 'notFound' }]);
        }
        const itemIds = data.lines.map((l) => l.itemId);
        await this.items.holdUnits(tx, tenantId, itemIds);
        const items = await this.items.findMany(tx, tenantId, itemIds);
        const stock = stockOfLines(data, new Map([...items].map(([key, i]) => [key, i.data])));
        const lineIds = data.lines.map(() => uuid7(now.getTime()));
        const by = { tenantId, createdBy: ctx.userId, createdAt: now };
        await this.purchases.create(tx, { ...by, id, data: unpaid(data), lineIds, stock });
        await this.accounts.change(tx, { ...by, farmId, itemIds }, async (accounts) => {
          for (const [i, line] of data.lines.entries()) {
            const [received, account, purchaseLineId] = [stock[i], accounts.get(line.itemId), lineIds[i]];
            if (!received || !account || !purchaseLineId) throw new Error('A purchase line lost its stock');
            const lot = { id: uuid7(now.getTime()), qty: received.qtyBase, unitCost: received.unitCost };
            await this.stock.addLot(tx, {
              ...lot,
              tenantId,
              farmId,
              itemId: line.itemId,
              purchaseLineId,
              expiryDate: line.expiryDate,
              receivedOn: data.purchaseDate,
              createdAt: now,
            });
            const purpose = {
              type: 'PURCHASE',
              refType: 'PURCHASE',
              refId: id,
              batchId: null,
              movedOn: data.purchaseDate,
              reason: null,
            } as const;
            account.receive(purpose, { ...lot, value: received.value });
          }
        });
        const { supplierId: partyId, total: amount, purchaseDate: date, paid, paymentMethod: method } = data;
        const debt = { ...by, partyType: 'SUPPLIER', partyId, farmId, debtId: id, amount, date } as const;
        await this.settlement.settleNew(tx, debt, method && { amount: paid, method, reference: null });
        return purchaseView(await this.saved(tx, tenantId, id));
      }),
    );
  }

  /**
   * For a wrong price, supplier or quantity (owner, 30 Dec 2026). The goods leave the stock as if they had
   * never come, and what was used since gets its cost again. The payment written down with the bill is
   * cancelled; other payments for it are an advance again.
   */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<PurchaseResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { farmId, supplierId } = (await this.visible(tx, ctx, tenantId, id)).data;
      await this.farms.lockFarm(tx, tenantId, farmId);
      await this.settlement.lockParty(tx, tenantId, 'SUPPLIER', supplierId);
      const purchase = await this.saved(tx, tenantId, id);
      if (purchase.cancelledAt) return purchaseView(purchase);
      const now = this.clock.now();
      const by = { cancelledAt: now, cancelledBy: ctx.userId, cancelReason: reason.trim() };
      await this.settlement.release(tx, { tenantId, partyType: 'SUPPLIER', debtId: id }, by);
      await this.purchases.cancel(tx, id, by);
      const change = { tenantId, farmId, purchaseId: id, createdBy: ctx.userId, createdAt: now };
      await this.accounts.reverse(tx, change);
      return purchaseView(await this.saved(tx, tenantId, id));
    });
  }

  async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id));
  }

  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    id: string,
  ): Promise<PurchaseRow> {
    const purchase = await this.purchases.find(tx, tenantId, id);
    assertCanSeePlace(ctx.farmAccess, purchase && { farmId: purchase.data.farmId, unitId: null });
    if (!purchase) throw new DomainError('NOT_FOUND');
    return purchase;
  }

  /** For the sync: what was made offline may still be on its way, so the purchase is sent again. */
  async assertArrived(ctx: RequestContext, itemIds: readonly string[], supplierId: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    await this.suppliers.assertArrived(ctx, supplierId, 'supplierId');
    const items = await this.db.run(toDbContext(ctx), (tx) => this.items.findMany(tx, tenantId, itemIds));
    const missing = itemIds.find((id) => !items.has(id));
    if (missing) {
      throw new DomainError('PARENT_MISSING', [{ field: 'itemId', issue: 'notFound', itemId: missing }]);
    }
  }

  private async saved(tx: TxClient, tenantId: string, id: string): Promise<PurchaseRow> {
    const purchase = await this.purchases.find(tx, tenantId, id);
    if (!purchase) throw new Error('The purchase was not saved');
    return purchase;
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

/** Class instances: @FinanceField() is read from the class. */
export function purchaseView(p: PurchaseRow): PurchaseResponse {
  const { lines, ...data } = p.data;
  const credit = lines.map((l) => ({ qty: l.qty, creditPrice: l.unitPrice, cashPrice: l.cashUnitPrice }));
  const pct = creditMarkupPct(credit);
  return Object.assign(new PurchaseResponse(), {
    id: p.id,
    ...data,
    supplierName: p.supplierName,
    lines: lines.map((l, i) => Object.assign(new PurchaseLineResponse(), { ...l, ...p.lines[i] })),
    creditMarkup: pct && toFixedString(creditMarkup(credit), 2),
    creditMarkupPct: pct && toFixedString(pct, 2),
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelledBy: p.cancelledBy,
    cancelReason: p.cancelReason,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
  });
}
