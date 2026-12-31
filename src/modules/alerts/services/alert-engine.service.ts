import { Inject, Injectable } from '@nestjs/common';

import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { dhakaDate, type LocalDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { AlertThresholdsService, countOf, textOf, type Thresholds } from '../../alert-thresholds';
import { BatchLedgerService, type BatchRow } from '../../batches';
import { WithdrawalService } from '../../health';
import { StockService } from '../../inventory';
import { BATCH_EVALUATORS, type Evaluator, type Signal } from '../domain/evaluators';
import { dayToCheck } from '../domain/missing-entry';
import { AlertFactsRepository } from '../repositories/alert-facts.repository';
import { type AlertRow, AlertsRepository } from '../repositories/alerts.repository';
import { AlertRaiserService } from './alert-raiser.service';

/** Named in an EXPIRY alert; the screen of the expiring stock shows all. */
const MAX_LOTS_NAMED = 20;

/**
 * Checks a batch or the stock of a farm against its thresholds (FR-ALT-01). Safe to repeat: the result
 * depends only on what is saved. Every check is one short transaction in the tenant.
 */
@Injectable()
export class AlertEngineService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly thresholds: AlertThresholdsService,
    private readonly batches: BatchLedgerService,
    private readonly stock: StockService,
    private readonly withdrawals: WithdrawalService,
    private readonly facts: AlertFactsRepository,
    private readonly alerts: AlertsRepository,
    private readonly raiser: AlertRaiserService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async checkBatch(tenantId: string, batchId: string, by: Evaluator['raisedBy']): Promise<void> {
    await this.withBatch(tenantId, batchId, async (tx, batch, open, thresholds, now) => {
      if (batch.status !== 'ACTIVE') {
        await this.endClosed(tx, tenantId, batch, open, now);
        return;
      }
      const openOf = new Map(open.map((a) => [a.type, a]));
      const facts = await this.facts.ofBatch(tx, tenantId, batch, dhakaDate(now));
      const subject = { tenantId, farmId: batch.farmId, batchId };
      for (const [type, { raisedBy, evaluate }] of BATCH_EVALUATORS) {
        const threshold = thresholds.get(type);
        if (!threshold) continue;
        const own = openOf.get(type);
        await this.raiser.settle(
          tx,
          subject,
          threshold,
          evaluate(facts, threshold, own?.occasion ?? null),
          own,
          { now, mayRaise: raisedBy === 'RECORD' || by === 'MORNING', grouped: raisedBy === 'RECORD' },
        );
      }
      const missing = openOf.get('MISSING_ENTRY');
      const day = facts.days.find((d) => d.date.toString() === missing?.occasion);
      if (missing && day) await this.alerts.end(tx, missing.id, 'CLEARED', now);
      const conflict = openOf.get('WITHDRAWAL_CONFLICT');
      const blocked = facts.withdrawalBlockedUntil?.isBefore(facts.today) === false;
      if (conflict && !blocked) await this.alerts.end(tx, conflict.id, 'CLEARED', now);
    });
  }

  /** A sale was tried within a withdrawal period (FR-SAL-07). News only when the period became longer. */
  async checkSale(tenantId: string, batchId: string, saleDate: LocalDate): Promise<void> {
    await this.withBatch(tenantId, batchId, async (tx, batch, open, thresholds, now) => {
      const threshold = thresholds.get('WITHDRAWAL_CONFLICT');
      if (batch.status !== 'ACTIVE' || !threshold) return;
      const { blockedUntil, products } = await this.withdrawals.on(tx, tenantId, batchId, saleDate);
      // The treatment may have been cancelled since.
      if (blockedUntil === null) return;
      const names = products.filter((p) => p.withdrawalVerified === true).map((p) => p.productName);
      const own = open.find((a) => a.type === 'WITHDRAWAL_CONFLICT');
      const subject = { tenantId, farmId: batch.farmId, batchId };
      const params = { date: saleDate.toString(), blockedUntil, products: [...new Set(names)] };
      const signal = { occasion: blockedUntil, params };
      await this.raiser.settle(tx, subject, threshold, signal, own, { now, mayRaise: true, grouped: true });
    });
  }

  /** `slot`: the time of the schedule. The day of the placement needs no entry yet. */
  async checkMissingEntry(tenantId: string, batchId: string, slot: Date): Promise<void> {
    await this.withBatch(tenantId, batchId, async (tx, batch, open, thresholds, now) => {
      const threshold = thresholds.get('MISSING_ENTRY');
      if (batch.status !== 'ACTIVE' || !threshold) return;
      const cutoff = textOf(threshold, 'cutoff');
      const day = dayToCheck(cutoff, slot);
      if (!day || day.toString() <= batch.data.startDate) return;
      if (await this.facts.hasEntry(tx, tenantId, batchId, day)) return;
      const date = day.toString();
      const own = open.find((a) => a.type === 'MISSING_ENTRY');
      const subject = { tenantId, farmId: batch.farmId, batchId };
      const signal = { occasion: date, params: { date, cutoff } };
      await this.raiser.settle(tx, subject, threshold, signal, own, { now, mayRaise: true, grouped: false });
    });
  }

  async checkStock(tenantId: string, farmId: string, by: Evaluator['raisedBy']): Promise<void> {
    const rules = await this.thresholds.rules();
    const now = this.clock.now();
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      await this.alerts.lockSubject(tx, farmId);
      const subject = { tenantId, farmId, batchId: null };
      const open = await this.alerts.lockOpen(tx, tenantId, subject);
      const thresholds = await this.thresholds.at(tx, rules, { tenantId, farmId, batch: null });
      const low = thresholds.get('LOW_STOCK');
      if (low) {
        const own = open.find((a) => a.type === 'LOW_STOCK');
        const signal = await this.lowStock(tx, tenantId, farmId, textOf(low, 'feedDaysBelow'));
        await this.raiser.settle(tx, subject, low, signal, own, { now, mayRaise: true, grouped: true });
      }
      const expiry = thresholds.get('EXPIRY');
      if (expiry) {
        const own = open.find((a) => a.type === 'EXPIRY');
        const until = dhakaDate(now).addDays(countOf(expiry, 'daysBefore'));
        const signal = await this.expiring(tx, tenantId, farmId, until);
        const mayRaise = by === 'MORNING';
        await this.raiser.settle(tx, subject, expiry, signal, own, { now, mayRaise, grouped: false });
      }
    });
  }

  private async withBatch(
    tenantId: string,
    batchId: string,
    check: (
      tx: TxClient,
      batch: BatchRow,
      open: readonly AlertRow[],
      thresholds: Thresholds,
      now: Date,
    ) => Promise<void>,
  ): Promise<void> {
    const rules = await this.thresholds.rules();
    const now = this.clock.now();
    await this.db.run(tenantJobDb(tenantId), async (tx) => {
      await this.alerts.lockSubject(tx, batchId);
      const batch = await this.batches.findOrNull(tx, tenantId, batchId);
      if (!batch) return;
      const { farmId } = batch;
      const open = await this.alerts.lockOpen(tx, tenantId, { farmId, batchId });
      await check(tx, batch, open, await this.thresholds.at(tx, rules, { tenantId, farmId, batch }), now);
    });
  }

  /** A suspected notifiable disease still has to be reported when the batch is gone. */
  private async endClosed(
    tx: TxClient,
    tenantId: string,
    batch: BatchRow,
    open: readonly AlertRow[],
    now: Date,
  ): Promise<void> {
    for (const alert of open) {
      if (alert.type === 'NOTIFIABLE_DISEASE') {
        const { suspicion } = await this.facts.ofBatch(tx, tenantId, batch, dhakaDate(now));
        if (!suspicion) await this.alerts.end(tx, alert.id, 'CLEARED', now);
      } else {
        await this.alerts.end(tx, alert.id, 'BATCH_CLOSED', now);
      }
    }
  }

  private async lowStock(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    lowBelowDays: string,
  ): Promise<Signal | null> {
    const { low, onHandKg, dailyUseKg, daysRemaining } = await this.stock.feed(
      tx,
      tenantId,
      farmId,
      lowBelowDays,
    );
    return low ? { occasion: null, params: { daysRemaining, onHandKg, dailyUseKg } } : null;
  }

  private async expiring(
    tx: TxClient,
    tenantId: string,
    farmId: string,
    until: LocalDate,
  ): Promise<Signal | null> {
    const lots = await this.stock.expiringOn(tx, tenantId, farmId, until);
    if (lots.length === 0) return null;
    return {
      occasion: lots.map((l) => l.id).join(','),
      params: {
        count: lots.length,
        lots: lots.slice(0, MAX_LOTS_NAMED).map(({ id, itemId, itemName, batchNo, expiryDate }) => ({
          lotId: id,
          itemId,
          itemName,
          batchNo,
          expiryDate,
        })),
      },
    };
  }
}
