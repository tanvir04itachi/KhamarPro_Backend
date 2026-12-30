import { Injectable } from '@nestjs/common';

import { type JobPayloads, type QueueName } from '../../jobs/queue-names';

export type JobProcessor<Q extends QueueName> = (payload: JobPayloads[Q]) => Promise<void>;

/** The processor of each queue, registered by the module that owns it (onModuleInit). */
@Injectable()
export class JobRegistry {
  private readonly processors = new Map<QueueName, (payload: never) => Promise<void>>();

  register<Q extends QueueName>(queue: Q, processor: JobProcessor<Q>): void {
    if (this.processors.has(queue)) throw new Error(`Two processors for ${queue}`);
    this.processors.set(queue, processor);
  }

  queues(): QueueName[] {
    return [...this.processors.keys()];
  }

  /** `payload` was written by OutboxService with the type of this queue. */
  async run(queue: QueueName, payload: unknown): Promise<void> {
    const processor = this.processors.get(queue);
    if (!processor) throw new Error(`No processor for ${queue}`);
    await processor(payload as never);
  }
}
