import { JobRegistry } from '../../src/infrastructure/queue';
import { type QueueName } from '../../src/jobs/queue-names';
import { type SyncWorld } from './sync-world';

/** What the worker does: runs the jobs of a queue that wait, also those that these make. */
export async function runJobs(world: SyncWorld, queue: QueueName): Promise<number> {
  let done = 0;
  for (;;) {
    const jobs = await world.admin.jobOutbox.findMany({ where: { queue }, orderBy: { id: 'asc' } });
    if (jobs.length === 0) return done;
    await world.admin.jobOutbox.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
    for (const job of jobs) {
      await world.service(JobRegistry).run(queue, job.payload);
      done += 1;
    }
  }
}
