import { consumeFifo, wavgConsumptionCost } from '../../../shared/calculations';
import { type Decimal, sum, toDecimal, toFixedString } from '../../../shared/money';

/** How consumption is costed (FR-INV-08): tenant setting `costingMethod`; weighted average by default. */
export type CostingMethod = 'WAVG' | 'FIFO';
export const costingMethodOf = (settings: unknown): CostingMethod =>
  (settings as { costingMethod?: unknown } | null | undefined)?.costingMethod === 'FIFO' ? 'FIFO' : 'WAVG';

/** Value of the stock on hand; negative quantity and value: used without stock (BR-03). */
export interface Balance {
  readonly qtyOnHand: string;
  readonly avgCost: string;
  readonly value: string;
}

export interface Lot {
  readonly id: string;
  readonly receivedOn: string;
  readonly qtyRemaining: string;
  readonly unitCost: string;
}

/** What a movement belongs to. */
export interface Purpose {
  readonly type: 'PURCHASE' | 'CONSUME' | 'ADJUST';
  readonly refType: string;
  readonly refId: string;
  readonly batchId: string | null;
  readonly movedOn: string;
  readonly reason: string | null;
}

/** Used without stock and not covered yet, at the cost known at that time. */
export interface Owed {
  readonly purpose: Purpose;
  readonly qty: string;
  readonly value: string;
}

/** What one record has taken from a lot so far; `lotId` null: without stock. */
export interface Taken {
  readonly lotId: string | null;
  readonly qty: string;
  readonly value: string;
}

export interface Move extends Purpose {
  readonly lotId: string | null;
  /** Signed, like the value: negative when it went out. */
  readonly qty: string;
  readonly unitCost: string;
  readonly value: string;
}

const ZERO = toDecimal(0);
const cents = (value: Decimal): Decimal => toDecimal(toFixedString(value, 2));

/**
 * The stock of one item on one farm while a request changes it (DomainModel §5.8). Lots are always used
 * oldest first, so that the expiry list is right; the method decides only the cost. Whoever takes the last
 * of the stock takes the whole value that is left, so an empty store is worth nothing.
 *
 * What was used without stock is kept apart. When goods arrive it is taken from them, at their real cost:
 * a farmer often writes down the feed before the bill.
 *
 * The values of all moves add up to the value of the balance.
 */
export class StockAccount {
  readonly moves: Move[] = [];
  /** Batches other than the one being recorded whose feed got its real cost. */
  readonly settledBatches = new Set<string>();
  private readonly lots: { id: string; receivedOn: string; left: Decimal; unitCost: Decimal }[];
  private readonly changed = new Set<string>();
  private owed: { purpose: Purpose; qty: Decimal; value: Decimal }[];
  private qty: Decimal;
  private value: Decimal;
  /** Of the stock; the last known one while there is none. */
  private avgCost: Decimal;

  /** `lots` oldest first; `owed` in the order it was used. */
  constructor(
    private readonly method: CostingMethod,
    balance: Balance,
    lots: readonly Lot[],
    owed: readonly Owed[],
  ) {
    this.lots = lots.map((l) => ({
      id: l.id,
      receivedOn: l.receivedOn,
      left: toDecimal(l.qtyRemaining),
      unitCost: toDecimal(l.unitCost),
    }));
    this.owed = owed.map((o) => ({ purpose: o.purpose, qty: toDecimal(o.qty), value: toDecimal(o.value) }));
    this.qty = sum(this.lots.map((l) => l.left));
    this.value = toDecimal(balance.value).plus(sum(this.owed.map((o) => o.value)));
    this.avgCost = this.qty.isZero() ? toDecimal(balance.avgCost) : this.value.dividedBy(this.qty);
  }

  /** In the store, whatever is owed. */
  get available(): string {
    return toFixedString(this.qty, 3);
  }

  balance(): Balance {
    return {
      qtyOnHand: toFixedString(this.qty.minus(sum(this.owed.map((o) => o.qty))), 3),
      avgCost: toFixedString(this.avgCost, 6),
      value: toFixedString(this.value.minus(sum(this.owed.map((o) => o.value))), 2),
    };
  }

  changedLots(): { readonly id: string; readonly qtyRemaining: string }[] {
    return this.lots
      .filter((l) => this.changed.has(l.id))
      .map((l) => ({ id: l.id, qtyRemaining: toFixedString(l.left, 3) }));
  }

  /** Goods that came in, as a lot of their own. `value` is exact, `unitCost` rounded. */
  receive(purpose: Purpose, lot: { id: string; qty: string; unitCost: string; value: string }): void {
    const { id, qty, unitCost, value } = lot;
    const later = this.lots.findIndex((l) => l.receivedOn > purpose.movedOn);
    this.lots.splice(later < 0 ? this.lots.length : later, 0, {
      id,
      receivedOn: purpose.movedOn,
      left: toDecimal(qty),
      unitCost: toDecimal(unitCost),
    });
    this.moves.push({ ...purpose, lotId: id, qty: toFixedString(qty, 3), unitCost, value });
    this.put(toDecimal(qty), toDecimal(value));
    this.settle();
  }

  /** What one lot still has. */
  leftIn(lotId: string): string {
    return toFixedString(this.lots.find((l) => l.id === lotId)?.left ?? 0, 3);
  }

  /**
   * Takes from the store, oldest lot first or only from `lotId`. What is missing is owed at the last known
   * cost; the caller has checked BR-03, and that a chosen lot has enough.
   */
  consume(purpose: Purpose, qty: string, lotId: string | null = null): void {
    const missing = this.take(purpose, toDecimal(qty), lotId);
    if (missing.isZero()) return;
    const value = cents(missing.times(this.avgCost));
    const debt = this.debtOf(purpose);
    if (debt) {
      debt.qty = debt.qty.plus(missing);
      debt.value = debt.value.plus(value);
    } else {
      this.owed.push({ purpose, qty: missing, value });
    }
    this.move(purpose, null, missing.negated(), value.negated(), this.avgCost);
  }

  /** A record was corrected: gives back what it took last, first of all what it took without stock. */
  giveBack(purpose: Purpose, taken: readonly Taken[], qty: string): void {
    let rest = toDecimal(qty);
    const age = (t: Taken): number =>
      t.lotId === null ? Infinity : this.lots.findIndex((l) => l.id === t.lotId);
    for (const t of [...taken].sort((a, b) => age(b) - age(a))) {
      if (rest.isZero()) break;
      const had = toDecimal(t.qty);
      const back = had.lessThan(rest) ? had : rest;
      const value = cents(toDecimal(t.value).times(back).dividedBy(had));
      rest = rest.minus(back);
      if (t.lotId === null) {
        this.release(purpose, back, value);
        continue;
      }
      const lot = this.lots.find((l) => l.id === t.lotId);
      if (!lot) throw new Error('The lot of a movement was not loaded');
      lot.left = lot.left.plus(back);
      this.changed.add(lot.id);
      this.move(purpose, lot.id, back, value, value.dividedBy(back));
      this.put(back, value);
    }
    if (!rest.isZero()) throw new Error('More was given back than was taken');
    this.settle();
  }

  /** Covers what was used without stock, oldest first, and books it at the cost of the goods. */
  private settle(): void {
    for (const debt of [...this.owed]) {
      if (this.qty.isZero()) break;
      const covered = debt.qty.lessThan(this.qty) ? debt.qty : this.qty;
      const { purpose } = debt;
      this.release(purpose, covered, cents(debt.value.times(covered).dividedBy(debt.qty)));
      this.take(purpose, covered);
      if (purpose.batchId) this.settledBatches.add(purpose.batchId);
    }
  }

  private debtOf(purpose: Purpose): { purpose: Purpose; qty: Decimal; value: Decimal } | undefined {
    return this.owed.find((o) => o.purpose.refId === purpose.refId);
  }

  private release(purpose: Purpose, qty: Decimal, value: Decimal): void {
    const debt = this.debtOf(purpose);
    if (!debt) throw new Error('What was used without stock was not loaded');
    debt.qty = debt.qty.minus(qty);
    debt.value = debt.value.minus(value);
    this.owed = this.owed.filter((o) => !o.qty.isZero());
    this.move(purpose, null, qty, value, value.dividedBy(qty));
  }

  /** Oldest lot first; returns what the store, or the chosen lot, did not have. */
  private take(purpose: Purpose, qty: Decimal, lotId: string | null = null): Decimal {
    const { takes, shortfall } = consumeFifo(
      this.lots
        .filter((l) => lotId === null || l.id === lotId)
        .map((l) => ({ lotId: l.id, qtyRemaining: l.left, unitCost: l.unitCost })),
      qty,
    );
    const avgCost = this.avgCost;
    for (const t of takes) {
      const lot = this.lots.find((l) => l.id === t.lotId);
      if (!lot) throw new Error('A lot was lost');
      const left = this.qty.minus(t.qty);
      const cost = cents(this.method === 'FIFO' ? t.cost : wavgConsumptionCost(t.qty, avgCost));
      const value = left.isZero() || cost.greaterThan(this.value) ? this.value : cost;
      lot.left = lot.left.minus(t.qty);
      this.changed.add(lot.id);
      this.move(
        purpose,
        lot.id,
        t.qty.negated(),
        value.negated(),
        this.method === 'FIFO' ? lot.unitCost : avgCost,
      );
      this.put(t.qty.negated(), value.negated());
    }
    return shortfall;
  }

  private put(qty: Decimal, value: Decimal): void {
    this.qty = this.qty.plus(qty);
    this.value = this.value.plus(value);
    if (this.qty.greaterThan(ZERO)) this.avgCost = this.value.dividedBy(this.qty);
  }

  private move(
    purpose: Purpose,
    lotId: string | null,
    qty: Decimal,
    value: Decimal,
    unitCost: Decimal,
  ): void {
    this.moves.push({
      ...purpose,
      lotId,
      qty: toFixedString(qty, 3),
      unitCost: toFixedString(unitCost, 6),
      value: toFixedString(value, 2),
    });
  }
}
