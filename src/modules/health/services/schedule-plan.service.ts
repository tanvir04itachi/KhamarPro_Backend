import { Injectable, type OnModuleInit } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { type BatchListener, BatchLifecycleService, type BatchRow } from '../../batches';
import { planTasks } from '../domain/schedule.rules';
import { ScheduleTasksRepository } from '../repositories/schedule-tasks.repository';

/**
 * Makes the tasks of a batch from its copy of the template (FR-HLT-02). Everything runs in the caller's
 * transaction, which has made or locked the batch.
 */
@Injectable()
export class SchedulePlanService implements OnModuleInit, BatchListener {
  constructor(
    private readonly tasks: ScheduleTasksRepository,
    private readonly lifecycle: BatchLifecycleService,
  ) {}

  onModuleInit(): void {
    this.lifecycle.register(this);
  }

  placed(tx: TxClient, tenantId: string, batch: BatchRow, now: Date): Promise<void> {
    return this.extend(tx, tenantId, batch, now);
  }

  async startMoved(tx: TxClient, tenantId: string, batch: BatchRow, days: number, now: Date): Promise<void> {
    await this.tasks.shiftOpen(tx, tenantId, batch.id, days);
    await this.extend(tx, tenantId, batch, now);
  }

  /** Adds the tasks of the next weeks. Existing ones stay as they are, so this may run at any time. */
  async extend(tx: TxClient, tenantId: string, batch: BatchRow, now: Date): Promise<void> {
    if (batch.status !== 'ACTIVE' || !batch.template) return;
    const planned = planTasks({
      schedule: batch.template.schedule,
      startDate: LocalDate.parse(batch.data.startDate),
      recordedOn: dhakaDate(batch.createdAt),
      today: dhakaDate(now),
    });
    if (planned.length > 0) await this.tasks.add(tx, tenantId, batch.id, planned, now);
  }
}
