import { Inject, Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { dhakaStartOfDayUtc, type LocalDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { fuelShares, outageDays } from '../domain/power-outage.rules';
import { PowerOutagesRepository } from '../repositories/power-outages.repository';

/** The generator fuel of power cuts as a cost of the batches, for the module of the expenses (FR-DLY-13). */
@Injectable()
export class OutageFuelService {
  constructor(
    private readonly outages: PowerOutagesRepository,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async farmOf(tx: TxClient, tenantId: string, outageId: string): Promise<string | null> {
    return (await this.outages.find(tx, tenantId, outageId))?.farmId ?? null;
  }

  /** Outages with a fuel cost that touch these days. */
  idsBetween(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<string[]> {
    const before = dhakaStartOfDayUtc(to.addDays(1));
    return this.outages.withFuel(tx, tenantId, farmId, dhakaStartOfDayUtc(from), before);
  }

  /** What each batch carries of the fuel, for every outage asked for; empty where there is no cost. */
  async shares(
    tx: TxClient,
    tenantId: string,
    outageIds: readonly string[],
  ): Promise<Map<string, { readonly batchId: string; readonly amount: string; readonly weight: string }[]>> {
    const now = this.clock.now();
    const shares = new Map<string, { batchId: string; amount: string; weight: string }[]>();
    for (const { id, farmId, data } of await this.outages.findMany(tx, tenantId, outageIds)) {
      const { from, to } = outageDays(data, now);
      const batches = data.fuelCost === null ? [] : await this.ledger.onFarm(tx, tenantId, farmId, from, to);
      const own = fuelShares(data, batches, now).flatMap(({ batch, amount, weight }) =>
        amount === null || amount === '0.00' ? [] : [{ batchId: batch.id, amount, weight: `${weight}.000` }],
      );
      shares.set(id, own);
    }
    return shares;
  }
}
