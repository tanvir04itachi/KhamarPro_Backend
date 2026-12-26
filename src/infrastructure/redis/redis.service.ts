import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';

/**
 * Redis-compatible store (Memurai on the developer's Windows machine). It is NOT durable: anything that must
 * survive a restart lives in Postgres. The app boots without Redis and reports it on /health.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private lastErrorLoggedAt = 0;
  readonly client: Redis;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.client = new Redis(config.redisUrl, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 5_000,
      retryStrategy: (attempt) => Math.min(attempt * 500, 10_000),
    });
    this.client.on('error', (err: Error) => {
      // Reconnect attempts repeat; log at most once a minute.
      const now = Date.now();
      if (now - this.lastErrorLoggedAt > 60_000) {
        this.lastErrorLoggedAt = now;
        this.logger.warn({ err: err.message }, 'Redis unavailable; retrying');
      }
    });
  }

  onModuleInit(): void {
    this.client.connect().catch(() => {
      // Logged by the error handler above; the retry strategy keeps trying.
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
    await Promise.resolve();
  }

  /** PING with a deadline; throws when Redis is not reachable. */
  async ping(timeoutMs = 2_000): Promise<void> {
    if (this.client.status !== 'ready') throw new Error(`Redis status ${this.client.status}`);
    await withTimeout(this.client.ping(), timeoutMs, 'Redis PING timed out');
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
