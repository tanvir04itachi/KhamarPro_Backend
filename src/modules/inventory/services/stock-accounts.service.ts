import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';
import { BatchLedgerService } from '../../batches';
import { costingMethodOf, type StockAccount } from '../domain/costing';
import { ItemsRepository } from '../repositories/items.repository';
import { StockRepository } from '../repositories/stock.repository';

/** Changes within this time make one check. */
const ALERT_DELAY_MS = 2_000;

/**
 * Every change of the stock goes through here: the items keep their units, the balances are locked, and the
 * movements, lots and balances are written together (INV-04). Runs in the caller's transaction.
 */
@Injectable()
export class StockAccountsService {
  constructor(
    private readonly stock: StockRepository,
    private readonly items: ItemsRepository,
    private readonly batches: BatchLedgerService,
    private readonly outbox: OutboxService,
  ) {}

  async change(
    tx: TxClient,
    where: {
      readonly tenantId: string;
      readonly farmId: string;
      readonly itemIds: readonly string[];
      readonly correctedRef?: string;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
    act: (accounts: ReadonlyMap<string, StockAccount>) => Promise<void> | void,
  ): Promise<void> {
    const { tenantId, farmId, createdBy, createdAt } = where;
    await this.items.holdUnits(tx, tenantId, where.itemIds);
    const method = costingMethodOf(await this.batches.tenantSettings(tx, tenantId));
    const accounts = await this.stock.openAccounts(tx, where, method);
    await act(accounts);
    const settled = new Set<string>();
    for (const [itemId, account] of [...accounts].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (account.moves.length === 0) continue;
      await this.stock.saveAccount(tx, account, { tenantId, farmId, itemId, createdBy, createdAt });
      for (const id of account.settledBatches) settled.add(id);
    }
    await this.batches.costsChanged(tx, tenantId, [...settled]);
    // Low or enough again: the alerts look at it after the transaction. The row of the job is a lock until
    // then, so it is named by an item that is locked already: one row for the whole farm would deadlock.
    const [firstItem] = [...accounts.keys()].sort();
    if (firstItem === undefined) return;
    await this.outbox.enqueue(
      tx,
      'alert-eval',
      { kind: 'STOCK', tenantId, farmId },
      { jobId: `alert:stock:${farmId}:${firstItem}`, delayMs: ALERT_DELAY_MS },
    );
  }
}
