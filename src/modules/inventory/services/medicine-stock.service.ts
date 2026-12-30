import { Injectable } from '@nestjs/common';
import { type ItemCategory, type QtyUnit } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { PACK_UNITS, toStockUnit } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { sum, toDecimal, toFixedString } from '../../../shared/money';
import { type Purpose, type StockAccount } from '../domain/costing';
import { ItemsRepository } from '../repositories/items.repository';
import { StockRepository } from '../repositories/stock.repository';
import { StockAccountsService } from './stock-accounts.service';

export interface StockItem {
  readonly name: string;
  readonly category: ItemCategory;
  readonly productId: string | null;
  /** As on the label. */
  readonly withdrawalDays: number | null;
  readonly product: { readonly withdrawalDays: number | null; readonly withdrawalVerified: boolean } | null;
}

/** What the label of the oldest lot says, and whether more was used than there was. */
export interface TakenGoods {
  readonly batchNo: string | null;
  readonly expiryDate: string | null;
  readonly short: boolean;
}

/** Whose stock, and on behalf of whom. */
interface Use {
  readonly tenantId: string;
  readonly farmId: string;
  readonly batchId: string;
  readonly eventId: string;
  readonly eventDate: string;
  readonly itemId: string;
  readonly userId: string;
  readonly now: Date;
}

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);

const purposeOf = (use: Use, reason: string | null): Purpose => ({
  type: 'CONSUME',
  refType: 'HEALTH_EVENT',
  refId: use.eventId,
  batchId: use.batchId,
  movedOn: use.eventDate,
  reason,
});

/** What a vaccination or treatment takes from the stock, for the module of the health records (FR-HLT-04). */
@Injectable()
export class MedicineStockService {
  constructor(
    private readonly items: ItemsRepository,
    private readonly stock: StockRepository,
    private readonly accounts: StockAccountsService,
  ) {}

  async item(tx: TxClient, tenantId: string, itemId: string): Promise<StockItem | null> {
    const item = await this.items.find(tx, tenantId, itemId);
    if (!item) return null;
    const { name, category, productId, withdrawalDays } = item.data;
    return { name, category, productId, withdrawalDays, product: item.product };
  }

  /**
   * Takes `qty` out, oldest lot first or from the chosen one, and charges it to the batch. More than there
   * is needs `override`, a reason (BR-03). Returns what the label of the lot says. The caller holds the lock
   * of the batch and settles its figures afterwards.
   */
  async use(
    tx: TxClient,
    use: Use & {
      readonly qty: string;
      readonly qtyUnit: QtyUnit;
      readonly lotId: string | null;
      readonly override: string | null;
    },
  ): Promise<TakenGoods> {
    const { tenantId, farmId, itemId, lotId } = use;
    let isShort = false;
    if (lotId) {
      const lot = await this.stock.lot(tx, tenantId, lotId);
      if (lot?.itemId !== itemId || lot.farmId !== farmId) throw invalid('lotId', 'notFound');
    }
    await this.change(tx, use, async (account) => {
      // Read under the lock that keeps the unit and pack size of the item.
      const qty = await this.inStockUnit(tx, use);
      const available = lotId ? account.leftIn(lotId) : account.available;
      const short = toDecimal(qty).minus(toDecimal(available));
      if (short.greaterThan(0) && (use.override === null || lotId)) {
        throw new DomainError('INSUFFICIENT_STOCK', [
          {
            field: 'qty',
            issue: lotId ? 'notEnoughInLot' : 'notEnough',
            itemId,
            available,
            missing: toFixedString(short, 3),
          },
        ]);
      }
      isShort = short.greaterThan(0);
      account.consume(purposeOf(use, isShort ? use.override : null), qty, lotId);
    });
    const taken = await this.stock.takenBy(tx, tenantId, use.eventId);
    const lots = await Promise.all(
      taken.flatMap((t) => (t.lotId ? [this.stock.lot(tx, tenantId, t.lotId)] : [])),
    );
    const label = lots
      .flatMap((l) => (l ? [l] : []))
      .sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : 1))[0];
    return { batchNo: label?.batchNo ?? null, expiryDate: label?.expiryDate ?? null, short: isShort };
  }

  /** The record was cancelled: everything it took goes back. */
  async giveBack(tx: TxClient, use: Use): Promise<void> {
    await this.change(tx, use, async (account) => {
      const taken = await this.stock.takenBy(tx, use.tenantId, use.eventId);
      if (taken.length === 0) return;
      const qty = toFixedString(sum(taken.map((t) => t.qty)), 3);
      account.giveBack(purposeOf(use, null), taken, qty);
    });
  }

  costsOf(
    tx: TxClient,
    tenantId: string,
    eventIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly cost: string; readonly short: boolean }>> {
    return this.stock.costsOf(tx, tenantId, eventIds);
  }

  private async change(tx: TxClient, use: Use, act: (account: StockAccount) => Promise<void>): Promise<void> {
    const { tenantId, farmId, itemId, eventId, userId, now } = use;
    const where = {
      tenantId,
      farmId,
      itemIds: [itemId],
      correctedRef: eventId,
      createdBy: userId,
      createdAt: now,
    };
    await this.accounts.change(tx, where, async (accounts) => {
      const account = accounts.get(itemId);
      if (!account) throw new Error('The stock of an item was not opened');
      await act(account);
    });
  }

  private async inStockUnit(
    tx: TxClient,
    use: {
      readonly tenantId: string;
      readonly itemId: string;
      readonly qty: string;
      readonly qtyUnit: QtyUnit;
    },
  ): Promise<string> {
    const item = await this.items.find(tx, use.tenantId, use.itemId);
    if (!item) throw invalid('itemId', 'notFound');
    const { unit, packSizeKg, dosesPerVial } = item.data;
    const qty = toStockUnit(use.qty, use.qtyUnit, unit, packSizeKg ?? dosesPerVial);
    if (!qty) {
      throw invalid('qtyUnit', use.qtyUnit === PACK_UNITS[unit] ? 'packSizeMissing' : 'unitDoesNotFit', {
        unit,
      });
    }
    const fixed = toFixedString(qty, 3);
    if (toDecimal(fixed).isZero()) throw invalid('qty', 'tooSmall');
    return fixed;
  }
}
