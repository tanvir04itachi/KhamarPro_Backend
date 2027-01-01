import { Injectable, type OnModuleInit } from '@nestjs/common';

import { SYSTEM_DB, TenantPrismaService } from '../../../infrastructure/prisma';
import { JobRegistry, OutboxService } from '../../../infrastructure/queue';
import { type ExpenseAllocationJob } from '../../../jobs/queue-names';
import { AllocationsRepository } from '../repositories/allocations.repository';
import { AllocationService } from '../services/allocation.service';

const TENANTS_PER_TRANSACTION = 200;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/**
 * `expense-allocation`: shares common costs again after a change, and every night. The nightly one makes a
 * job per tenant, so one that fails is tried again alone.
 */
@Injectable()
export class ExpenseAllocationProcessor implements OnModuleInit {
  constructor(
    private readonly jobs: JobRegistry,
    private readonly outbox: OutboxService,
    private readonly db: TenantPrismaService,
    private readonly repository: AllocationsRepository,
    private readonly allocation: AllocationService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('expense-allocation', (job) => this.run(job));
  }

  private run(job: ExpenseAllocationJob): Promise<void> {
    switch (job.kind) {
      case 'BATCH':
        return this.allocation.batchChanged(job.tenantId, job.batchId);
      case 'OUTAGE':
        return this.allocation.outageChanged(job.tenantId, job.outageId);
      case 'TENANT':
        return this.allocation.tenantDay(job.tenantId);
      case 'ALL_TENANTS':
        return this.fanOut(job.slot);
    }
  }

  private async fanOut(slot: string): Promise<void> {
    let after: string | undefined = FIRST_ID;
    while (after !== undefined) {
      const from: string = after;
      after = await this.db.run(SYSTEM_DB, async (tx) => {
        const ids = await this.repository.tenantIds(tx, from, TENANTS_PER_TRANSACTION);
        for (const tenantId of ids) {
          const jobId = `expense:${slot}:${tenantId}`;
          await this.outbox.enqueue(tx, 'expense-allocation', { kind: 'TENANT', tenantId, slot }, { jobId });
        }
        return ids.length === TENANTS_PER_TRANSACTION ? ids.at(-1) : undefined;
      });
    }
  }
}
