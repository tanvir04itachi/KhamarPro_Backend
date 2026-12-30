import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { type BatchRow } from '../repositories/batches.repository';

/** What another module does when a batch is placed, in the transaction that places it. */
export interface BatchListener {
  placed(tx: TxClient, tenantId: string, batch: BatchRow, now: Date): Promise<void>;
  /** The placement day was corrected; `batch` has the new one. The batch is locked. */
  startMoved(tx: TxClient, tenantId: string, batch: BatchRow, days: number, now: Date): Promise<void>;
}

/** Modules that build on batches register here, so that batches does not know them. */
@Injectable()
export class BatchLifecycleService {
  private readonly listeners: BatchListener[] = [];

  register(listener: BatchListener): void {
    this.listeners.push(listener);
  }

  async placed(tx: TxClient, tenantId: string, batch: BatchRow, now: Date): Promise<void> {
    for (const l of this.listeners) await l.placed(tx, tenantId, batch, now);
  }

  async startMoved(tx: TxClient, tenantId: string, batch: BatchRow, days: number, now: Date): Promise<void> {
    for (const l of this.listeners) await l.startMoved(tx, tenantId, batch, days, now);
  }
}
