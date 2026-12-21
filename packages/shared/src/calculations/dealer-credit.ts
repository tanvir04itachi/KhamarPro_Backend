import { type DealerLedgerType } from '../enums/domain';
import { Decimal, type DecimalInput, safeDivide, toDecimal } from '../money/decimal';

export interface CreditLine {
  readonly qty: DecimalInput;
  readonly creditPrice: DecimalInput;
  /** Cash price of the same item; lines without it are left out of the markup (DomainModel §5.5). */
  readonly cashPrice?: DecimalInput | null;
}

/** creditMarkup = Σ (creditPrice − cashPrice) × qty, over lines that have a cash price. */
export function creditMarkup(lines: readonly CreditLine[]): Decimal {
  return lines.reduce<Decimal>((acc, l) => {
    if (l.cashPrice === undefined || l.cashPrice === null) return acc;
    return acc.plus(toDecimal(l.creditPrice).minus(toDecimal(l.cashPrice)).times(toDecimal(l.qty)));
  }, new Decimal(0));
}

/** creditMarkupPct = creditMarkup / Σ (cashPrice × qty) × 100; null when no line has a cash price. */
export function creditMarkupPct(lines: readonly CreditLine[]): Decimal | null {
  const cashValue = lines.reduce<Decimal>((acc, l) => {
    if (l.cashPrice === undefined || l.cashPrice === null) return acc;
    return acc.plus(toDecimal(l.cashPrice).times(toDecimal(l.qty)));
  }, new Decimal(0));
  const r = safeDivide(creditMarkup(lines), cashValue);
  return r === null ? null : r.times(100);
}

export interface LedgerEntryAmount {
  readonly type: DealerLedgerType;
  /** Positive amount; for ADJUSTMENT the sign is meaningful (+ farmer owes more, − owes less). */
  readonly amount: DecimalInput;
  /** For REVERSAL: the type of the entry being reversed (its effect is undone). */
  readonly reversedType?: Exclude<DealerLedgerType, 'REVERSAL'>;
}

function effect(type: Exclude<DealerLedgerType, 'REVERSAL'>, amount: Decimal): Decimal {
  switch (type) {
    case 'CREDIT_SUPPLY':
    case 'ADJUSTMENT':
      return amount;
    case 'PAYMENT':
    case 'BUYBACK':
    case 'DISCOUNT':
      return amount.negated();
  }
}

/**
 * dealerNetBalance = Σ CREDIT_SUPPLY − Σ PAYMENT − Σ BUYBACK − Σ DISCOUNT ± ADJUSTMENT ∓ REVERSAL.
 * Positive means the farmer owes the dealer (DomainModel §5.5, TV-03).
 */
export function dealerNetBalance(entries: readonly LedgerEntryAmount[]): Decimal {
  return entries.reduce<Decimal>((acc, e) => {
    const amount = toDecimal(e.amount);
    if (e.type === 'REVERSAL') {
      if (!e.reversedType) throw new RangeError('A REVERSAL entry needs reversedType');
      return acc.minus(effect(e.reversedType, amount));
    }
    return acc.plus(effect(e.type, amount));
  }, new Decimal(0));
}

/** Who owes whom for a net balance. */
export function owedBy(netBalance: DecimalInput): 'FARMER' | 'DEALER' | 'NONE' {
  const b = toDecimal(netBalance);
  if (b.isZero()) return 'NONE';
  return b.isNegative() ? 'DEALER' : 'FARMER';
}
