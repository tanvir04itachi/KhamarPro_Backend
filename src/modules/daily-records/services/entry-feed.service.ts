import { Inject, Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type BatchRow } from '../../batches';
import { FeedStockService } from '../../inventory';
import { feedByItem, type FeedLine, type FeedLineInput, toFeedLine } from '../domain/daily-record.rules';
import { type EntryRow } from '../repositories/daily-records.repository';

/** The feed of an entry and the stock it comes from (FR-DLY-03, FR-INV-03). */
@Injectable()
export class EntryFeedService {
  constructor(
    private readonly stock: FeedStockService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * The lines as they are saved. Name and bag weight that are left out come from the item, or from
   * `before`, the lines the entry has already: a later change of the item does not change an old entry.
   */
  async lines(
    tx: TxClient,
    tenantId: string,
    lines: readonly FeedLineInput[],
    before: readonly FeedLine[] = [],
  ): Promise<FeedLine[]> {
    const ids = [...new Set(lines.flatMap((l) => (l.itemId ? [l.itemId.toLowerCase()] : [])))];
    const items = await this.stock.feeds(tx, tenantId, ids);
    return lines.map((line, i) => {
      const itemId = line.itemId?.toLowerCase();
      if (itemId === undefined) return toFeedLine(line);
      const old = before.find((f) => f.itemId === itemId && f.qtyUnit === line.qtyUnit);
      if (old) return toFeedLine(line, old);
      const item = items.get(itemId);
      if (!item) throw new DomainError('VALIDATION_FAILED', [{ field: `feed.${i}.itemId`, issue: 'noFeed' }]);
      return toFeedLine(line, { feedName: item.name, kgPerUnit: item.packSizeKg });
    });
  }

  /** Under the lock of the batch, before its figures are settled. */
  async take(
    tx: TxClient,
    tenantId: string,
    userId: string,
    batch: BatchRow,
    entry: EntryRow,
    override: string | null,
  ): Promise<void> {
    await this.stock.use(tx, {
      tenantId,
      farmId: batch.farmId,
      batchId: batch.id,
      entryId: entry.id,
      recordDate: entry.recordDate,
      wantedKg: feedByItem(entry.data.feed),
      override,
      userId,
      now: this.clock.now(),
    });
  }

  isShort(tx: TxClient, tenantId: string, entryId: string): Promise<boolean> {
    return this.stock.isShort(tx, tenantId, entryId);
  }
}
