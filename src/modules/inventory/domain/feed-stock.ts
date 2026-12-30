import { feedDaysRemaining, isLowStock } from '../../../shared/calculations';
import { type Decimal, sum, toDecimal, toFixedString } from '../../../shared/money';

export interface FeedStock {
  readonly onHandKg: string;
  readonly dailyUseKg: string;
  readonly daysRemaining: string | null;
  readonly low: boolean;
  readonly lowBelowDays: string;
}

/** Days until the store is empty; nothing lasts when more was used than there was. */
const daysLeft = (onHand: string, daily: Decimal): Decimal | null =>
  feedDaysRemaining(onHand.startsWith('-') ? 0 : onHand, [daily]);

/** The same for one item, from what the batches took of it. Null: not eaten in the last recorded days. */
export function lasting(
  qtyOnHand: string,
  perDay: string | undefined,
  lowBelowDays: string,
): { readonly daysRemaining: string | null; readonly low: boolean } {
  const days = perDay === undefined ? null : daysLeft(qtyOnHand, toDecimal(perDay));
  return { daysRemaining: days && toFixedString(days, 1), low: isLowStock(days, lowBelowDays) };
}

/**
 * How long the feed of a farm lasts (FR-INV-04, AC-10, TV-04): all feed in store against what the running
 * batches eat, each as the average of its last 3 recorded days. Feed that was recorded without an item
 * counts as eaten too. Without any feed bought here there is nothing to count down.
 */
export function feedStock(input: {
  /** Null when no feed was ever put into the stock of this farm. */
  readonly onHandKg: string | null;
  readonly dailyUseKg: readonly string[];
  readonly lowBelowDays: string;
}): FeedStock {
  const daily = sum(input.dailyUseKg);
  const days = input.onHandKg === null ? null : daysLeft(input.onHandKg, daily);
  return {
    onHandKg: toFixedString(input.onHandKg ?? 0, 3),
    dailyUseKg: toFixedString(daily, 3),
    daysRemaining: days && toFixedString(days, 1),
    low: isLowStock(days, input.lowBelowDays),
    lowBelowDays: input.lowBelowDays,
  };
}
