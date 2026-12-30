import { Inject, Injectable } from '@nestjs/common';

import { type JobPayloads, type QueueName } from '../../jobs/queue-names';
import { uuid7 } from '../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../shared/time/clock';
import { type TxClient } from '../prisma';
import { OutboxRepository } from './outbox.repository';

export interface EnqueueOptions {
  /**
   * Names the work with an id of its own, e.g. `kpi:<batchId>`. While a job of this name waits, another
   * request adds nothing.
   */
  readonly jobId: string;
  /** Collects the requests of this time into one job. */
  readonly delayMs?: number;
  /** Set by the CronRunner. */
  readonly cron?: { readonly job: string; readonly slot: Date };
}

/**
 * The only way to start background work (KhamarProBackendArchitecture §6.2): the job is written in the
 * transaction that needs it, so both are saved or neither. It never touches Redis. A job may run more than
 * once, so its processor must be idempotent.
 */
@Injectable()
export class OutboxService {
  constructor(
    private readonly repository: OutboxRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async enqueue<Q extends QueueName>(
    tx: TxClient,
    queue: Q,
    payload: JobPayloads[Q],
    options: EnqueueOptions,
  ): Promise<void> {
    const now = this.clock.now();
    await this.repository.add(tx, {
      id: uuid7(now.getTime()),
      tenantId: 'tenantId' in payload ? payload.tenantId : null,
      queue,
      jobId: options.jobId,
      payload,
      runAt: new Date(now.getTime() + (options.delayMs ?? 0)),
      createdAt: now,
      cron: options.cron ?? null,
    });
  }
}
