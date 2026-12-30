import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type TxClient } from '../prisma';

export interface NewJob {
  readonly id: string;
  readonly tenantId: string | null;
  readonly queue: string;
  readonly jobId: string;
  readonly payload: object;
  readonly runAt: Date;
  readonly createdAt: Date;
  readonly cron: { readonly job: string; readonly slot: Date } | null;
}

export interface OutboxJob {
  readonly id: string;
  readonly queue: string;
  readonly payload: Prisma.JsonValue;
}

export const UNKNOWN_ERROR = 'Unknown';

/** job_outbox access. `add` runs in the caller's context, everything else as SYSTEM. */
@Injectable()
export class OutboxRepository {
  /**
   * A job of this name that was not sent yet does the work of this one too. Its row is updated, not left
   * alone: the lock keeps the relay from sending it before this transaction, which it has to see, commits.
   */
  async add(db: TxClient, j: NewJob): Promise<void> {
    await db.$executeRaw`
      INSERT INTO job_outbox
        (id, tenant_id, queue, job_id, payload, run_at, created_at, cron_job, cron_slot)
      VALUES
        (${j.id}::uuid, ${j.tenantId}::uuid, ${j.queue}, ${j.jobId}, ${JSON.stringify(j.payload)}::jsonb,
         ${j.runAt}, ${j.createdAt}, ${j.cron?.job ?? null}, ${j.cron?.slot ?? null}::timestamptz)
      ON CONFLICT (queue, job_id) WHERE sent_at IS NULL DO UPDATE SET payload = EXCLUDED.payload`;
  }

  /** Locks due jobs. Another relay skips them, and a second request for the same work waits. */
  async lockDue(db: TxClient, queues: readonly string[], now: Date, limit: number): Promise<OutboxJob[]> {
    return db.$queryRaw<OutboxJob[]>`
      SELECT id::text, queue, payload FROM job_outbox
       WHERE sent_at IS NULL AND run_at <= ${now} AND queue = ANY(${[...queues]}::text[])
       ORDER BY run_at, id LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
  }

  async markSent(db: TxClient, ids: readonly string[], now: Date): Promise<void> {
    await db.jobOutbox.updateMany({ where: { id: { in: [...ids] } }, data: { sentAt: now } });
  }

  /** Locks jobs that were sent and have not finished, after `afterId`. Those just finishing are skipped. */
  async lockRunning(
    db: TxClient,
    queues: readonly string[],
    afterId: string,
    limit: number,
  ): Promise<OutboxJob[]> {
    return db.$queryRaw<OutboxJob[]>`
      SELECT id::text, queue, payload FROM job_outbox
       WHERE sent_at IS NOT NULL AND failed_at IS NULL AND id > ${afterId}::uuid
         AND queue = ANY(${[...queues]}::text[])
       ORDER BY id LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
  }

  /** The job is done: forget it, and close its cron slot. */
  async finish(db: TxClient, id: string, now: Date): Promise<void> {
    const rows = await db.$queryRaw<CronKey[]>`
      DELETE FROM job_outbox WHERE id = ${id}::uuid RETURNING cron_job AS "job", cron_slot AS "slot"`;
    await this.closeSlot(db, rows[0], { status: 'DONE', finishedAt: now });
  }

  /**
   * The job failed for good. The row stays to be looked at until `cleanup` removes it. The recheck may see
   * the failure first, without its reason; the reason then replaces UNKNOWN_ERROR.
   */
  async fail(db: TxClient, id: string, error: string, now: Date): Promise<void> {
    const rows = await db.$queryRaw<CronKey[]>`
      UPDATE job_outbox SET failed_at = ${now}, error = ${error}
       WHERE id = ${id}::uuid AND (failed_at IS NULL OR error = ${UNKNOWN_ERROR})
      RETURNING cron_job AS "job", cron_slot AS "slot"`;
    await this.closeSlot(db, rows[0], { status: 'FAILED', finishedAt: now, error });
  }

  async deleteFailed(db: TxClient, before: Date): Promise<number> {
    return (await db.jobOutbox.deleteMany({ where: { failedAt: { lt: before } } })).count;
  }

  private async closeSlot(
    db: TxClient,
    key: CronKey | undefined,
    data: Prisma.CronRunUpdateManyMutationInput,
  ): Promise<void> {
    if (!key?.job || !key.slot) return;
    await db.cronRun.updateMany({ where: { job: key.job, slot: key.slot }, data });
  }
}

interface CronKey {
  readonly job: string | null;
  readonly slot: Date | null;
}
