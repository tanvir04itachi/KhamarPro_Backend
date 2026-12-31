import { Injectable } from '@nestjs/common';

import { tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { OutboxService } from '../../../infrastructure/queue';

/** Several tries within these seconds are checked once. */
const DELAY_MS = 2_000;

/** Tells the alerts that somebody wanted to sell within a withdrawal period (FR-SAL-07). */
@Injectable()
export class WithdrawalAlertService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly outbox: OutboxService,
  ) {}

  async request(tx: TxClient, tenantId: string, batchId: string, saleDate: string): Promise<void> {
    await this.outbox.enqueue(
      tx,
      'alert-eval',
      { kind: 'SALE_BLOCKED', tenantId, batchId, saleDate },
      { jobId: `alert:sale:${batchId}:${saleDate}`, delayMs: DELAY_MS },
    );
  }

  /** After a refused sale, whose own transaction was rolled back. */
  async requestApart(tenantId: string, batchId: string, saleDate: string): Promise<void> {
    await this.db.runApart(tenantJobDb(tenantId), (tx) => this.request(tx, tenantId, batchId, saleDate));
  }
}
