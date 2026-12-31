import { Injectable, type OnModuleInit } from '@nestjs/common';

import { SYSTEM_DB, tenantJobDb, TenantPrismaService } from '../../../infrastructure/prisma';
import { JobRegistry, OutboxService } from '../../../infrastructure/queue';
import { type AlertCheck, type AlertJob } from '../../../jobs/queue-names';
import { LocalDate } from '../../../shared/money';
import { BatchLedgerService } from '../../batches';
import { StockService } from '../../inventory';
import { AlertsRepository } from '../repositories/alerts.repository';
import { AlertEngineService } from '../services/alert-engine.service';
import { AlertEscalationService } from '../services/alert-escalation.service';

const TENANTS_PER_TRANSACTION = 200;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/**
 * `alert-eval`: a check after a change, the wait for a reaction, and the scheduled checks. A scheduled one first makes a job per
 * tenant, so that every job works inside one tenant and one that fails is tried again alone.
 */
@Injectable()
export class AlertEvalProcessor implements OnModuleInit {
  constructor(
    private readonly jobs: JobRegistry,
    private readonly outbox: OutboxService,
    private readonly db: TenantPrismaService,
    private readonly alerts: AlertsRepository,
    private readonly batches: BatchLedgerService,
    private readonly stock: StockService,
    private readonly engine: AlertEngineService,
    private readonly escalation: AlertEscalationService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('alert-eval', (job) => this.run(job));
  }

  private run(job: AlertJob): Promise<void> {
    switch (job.kind) {
      case 'BATCH':
        return this.engine.checkBatch(job.tenantId, job.batchId, 'RECORD');
      case 'SALE_BLOCKED':
        return this.engine.checkSale(job.tenantId, job.batchId, LocalDate.parse(job.saleDate));
      case 'STOCK':
        return this.engine.checkStock(job.tenantId, job.farmId, 'RECORD');
      case 'ESCALATE':
        return this.escalation.escalate(job.tenantId, job.alertId);
      case 'TENANT':
        return this.checkTenant(job.tenantId, job.check, new Date(job.slot));
      case 'ALL_TENANTS':
        return this.fanOut(job.check, job.slot);
    }
  }

  private async fanOut(check: AlertCheck, slot: string): Promise<void> {
    let after: string | undefined = FIRST_ID;
    while (after !== undefined) {
      const from: string = after;
      after = await this.db.run(SYSTEM_DB, async (tx) => {
        const ids = await this.alerts.tenantIds(tx, from, TENANTS_PER_TRANSACTION);
        for (const tenantId of ids) {
          const jobId = `alert:${check}:${slot}:${tenantId}`;
          await this.outbox.enqueue(tx, 'alert-eval', { kind: 'TENANT', tenantId, check, slot }, { jobId });
        }
        return ids.length === TENANTS_PER_TRANSACTION ? ids.at(-1) : undefined;
      });
    }
  }

  private async checkTenant(tenantId: string, check: AlertCheck, slot: Date): Promise<void> {
    const ids = await this.db.run(tenantJobDb(tenantId), (tx) =>
      check === 'STOCK' ? this.stock.farmsWithStock(tx, tenantId) : this.batches.runningIds(tx, tenantId),
    );
    const errors: unknown[] = [];
    for (const id of ids) {
      try {
        if (check === 'STOCK') await this.engine.checkStock(tenantId, id, 'MORNING');
        else if (check === 'BATCHES') await this.engine.checkBatch(tenantId, id, 'MORNING');
        else await this.engine.checkMissingEntry(tenantId, id, slot);
      } catch (error) {
        // The others are not held up; the job is then tried again, which changes nothing for them.
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  }
}
