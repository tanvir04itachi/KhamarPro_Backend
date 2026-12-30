import { Injectable } from '@nestjs/common';

import { type TxClient } from '../prisma';

/** cron_run access, as SYSTEM. */
@Injectable()
export class CronRunRepository {
  /** False when the slot was taken before, by whomever. */
  async take(
    db: TxClient,
    run: { readonly job: string; readonly slot: Date; readonly now: Date; readonly skip: boolean },
  ): Promise<boolean> {
    const { count } = await db.cronRun.createMany({
      data: [
        {
          job: run.job,
          slot: run.slot,
          startedAt: run.now,
          status: run.skip ? 'SKIPPED' : 'ENQUEUED',
          finishedAt: run.skip ? run.now : null,
        },
      ],
      skipDuplicates: true,
    });
    return count === 1;
  }

  /** Keeps the latest slot of every job: without it a monthly job would run again. */
  async deleteOld(db: TxClient, before: Date): Promise<number> {
    return db.$executeRaw`
      DELETE FROM cron_run r
       WHERE r.slot < ${before}
         AND EXISTS (SELECT 1 FROM cron_run n WHERE n.job = r.job AND n.slot > r.slot)`;
  }
}
