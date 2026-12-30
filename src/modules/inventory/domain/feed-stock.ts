import { feedDaysRemaining, isLowStock } from '../../../shared/calculations';
import { sum, toFixedString } from '../../../shared/money';

export interface FeedStock {
  readonly onHandKg: string;
  readonly dailyUseKg: string;
  readonly daysRemaining: string | null;
  readonly low: boolean;
  readonly lowBelowDays: string;
}

/**
 * How long the feed of a farm lasts (FR-INV-04, AC-10, TV-04): all feed in store against what the running
 * batches eat, each as the average of its last 3 recorded days. Daily records do not name the item yet
 * (B21), so this is per farm. Without any feed bought here there is nothing to count down.
 */
export function feedStock(input: {
  /** Null when no feed was ever put into the stock of this farm. */
  readonly onHandKg: string | null;
  readonly dailyUseKg: readonly string[];
  readonly lowBelowDays: string;
}): FeedStock {
  const daily = sum(input.dailyUseKg);
  const days = input.onHandKg === null ? null : feedDaysRemaining(input.onHandKg, [daily]);
  return {
    onHandKg: toFixedString(input.onHandKg ?? 0, 3),
    dailyUseKg: toFixedString(daily, 3),
    daysRemaining: days && toFixedString(days, 1),
    low: isLowStock(days, input.lowBelowDays),
    lowBelowDays: input.lowBelowDays,
  };
}
