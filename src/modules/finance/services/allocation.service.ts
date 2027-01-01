import { Inject, Injectable } from '@nestjs/common';

import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchPresence } from '../../batches';
import { OutageFuelService } from '../../daily-records';
import { FarmDirectoryService } from '../../farms';
import { toColumn } from '../../payments';
import { type Share, sharesOf } from '../domain/allocation';
import { AllocationsRepository, type SharedExpense } from '../repositories/allocations.repository';

/** The nightly job looks back this far, so a night or two without the worker leaves no gap. */
const LOOK_BACK_DAYS = 7;

/**
 * Keeps the shares of the common costs right (FR-FIN-02, FR-DLY-13): when a cost is written down, when the
 * animals or the days of a batch change, and every night, because a period goes on.
 */
@Injectable()
export class AllocationService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly repository: AllocationsRepository,
    private readonly ledger: BatchLedgerService,
    private readonly farms: FarmDirectoryService,
    private readonly fuel: OutageFuelService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** What each batch carries of a cost up to today, without writing anything. */
  async sharesOf(
    tx: TxClient,
    tenantId: string,
    expense: Omit<SharedExpense, 'id'>,
  ): Promise<{ readonly shares: Share[]; readonly batches: ReadonlyMap<string, BatchPresence> }> {
    const { allocationRule: rule, unitId, farmId, amount } = expense;
    const today = dhakaDate(this.clock.now());
    const [from, to] = [LocalDate.parse(expense.periodFrom), LocalDate.parse(expense.periodTo)];
    if (rule === 'DIRECT' || expense.cancelled || from.isAfter(today))
      return { shares: [], batches: new Map() };
    const until = to.isAfter(today) ? today : to;
    const onFarm = await this.ledger.onFarm(tx, tenantId, farmId, from, until);
    const batches = onFarm.filter((b) => unitId === null || b.unitId === unitId);
    const unitIds = [...new Set(batches.map((b) => b.unitId))];
    const areas =
      rule === 'AREA' ? await this.farms.unitAreas(tx, tenantId, unitIds) : new Map<string, string>();
    return {
      shares: sharesOf({ amount, rule, from, to }, batches, areas, today),
      batches: new Map(batches.map((b) => [b.id, b])),
    };
  }

  /** Runs in the transaction that wrote or cancelled the expense. */
  async shareExpense(tx: TxClient, tenantId: string, farmId: string, expenseId: string): Promise<void> {
    await this.repository.lockFarm(tx, farmId);
    const expenses = await this.repository.sharedExpenses(tx, { tenantId, id: expenseId });
    await this.share(tx, tenantId, expenses, []);
  }

  /** After the animals or the days of a batch changed: the others on the farm carry more or less, too. */
  async batchChanged(tenantId: string, batchId: string): Promise<void> {
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      const batch = await this.repository.daysOfBatch(tx, tenantId, batchId);
      if (!batch) return;
      const { farmId, from } = batch;
      const to = batch.to ?? dhakaDate(this.clock.now());
      await this.repository.lockFarm(tx, farmId);
      const touching = this.repository.touching(tenantId, farmId, batchId, from.toString(), to.toString());
      const expenses = await this.repository.sharedExpenses(tx, touching);
      const before = await this.repository.outagesSharedWith(tx, tenantId, batchId);
      const during = await this.fuel.idsBetween(tx, tenantId, farmId, from, to);
      await this.share(tx, tenantId, expenses, [...new Set([...before, ...during])]);
      await this.ledger.keepClosingOverhead(tx, tenantId, batchId);
    });
  }

  async outageChanged(tenantId: string, outageId: string): Promise<void> {
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      const farmId = await this.fuel.farmOf(tx, tenantId, outageId);
      if (!farmId) return;
      await this.repository.lockFarm(tx, farmId);
      await this.share(tx, tenantId, [], [outageId]);
    });
  }

  /** The nightly job: one transaction per farm. */
  async tenantDay(tenantId: string): Promise<void> {
    const since = dhakaDate(this.clock.now()).addDays(-LOOK_BACK_DAYS);
    const farmIds = await this.db.run(tenantJobDb(tenantId), (tx) =>
      this.repository.farmsSharing(tx, tenantId, since.toString()),
    );
    for (const farmId of farmIds) {
      await this.db.run(tenantJobDb(tenantId), async (tx) => {
        await this.repository.lockFarm(tx, farmId);
        const running = { periodTo: { gte: toColumn(since.toString()) }, cancelledAt: null };
        const expenses = await this.repository.sharedExpenses(tx, { tenantId, farmId, ...running });
        await this.share(tx, tenantId, expenses, []);
      });
    }
  }

  /** The caller holds the lock of the farm. */
  private async share(
    tx: TxClient,
    tenantId: string,
    expenses: readonly SharedExpense[],
    outageIds: readonly string[],
  ): Promise<void> {
    const now = this.clock.now();
    const wanted = new Map<string, Share[]>();
    for (const e of expenses) wanted.set(e.id, (await this.sharesOf(tx, tenantId, e)).shares);
    const fuel = await this.fuel.shares(tx, tenantId, outageIds);
    const changed = new Set([
      ...(await this.repository.replace(tx, tenantId, 'expenseId', wanted, now)),
      ...(await this.repository.replace(tx, tenantId, 'powerOutageId', fuel, now)),
    ]);
    await this.ledger.costsChanged(tx, tenantId, [...changed].sort());
  }
}
