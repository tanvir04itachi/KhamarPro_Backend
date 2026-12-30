import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';

/** Runs `log` at most once a minute: a store that is down fails again and again. */
export function onceAMinute(log: (error: unknown) => void): (error: unknown) => void {
  let last = 0;
  return (error) => {
    const now = Date.now();
    if (now - last <= 60_000) return;
    last = now;
    log(error);
  };
}

export interface RedisClientOptions {
  /** False: a command fails at once while there is no connection. */
  readonly enableOfflineQueue?: boolean;
  readonly maxRetriesPerRequest: number | null;
}

/** A client that keeps trying to connect. The caller connects and disconnects it. */
export function redisClient(url: string, logger: Logger, options: RedisClientOptions): Redis {
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 5_000,
    retryStrategy: (attempt) => Math.min(attempt * 500, 10_000),
    ...options,
  });
  client.on(
    'error',
    onceAMinute((err) =>
      logger.warn({ err: err instanceof Error ? err.message : err }, 'Redis unavailable; retrying'),
    ),
  );
  return client;
}

/**
 * Redis-compatible store (Memurai on the developer's Windows machine). It is NOT durable: anything that must
 * survive a restart lives in Postgres. The app boots without Redis and reports it on /health.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.client = redisClient(config.redisUrl, this.logger, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });
  }

  onModuleInit(): void {
    this.client.connect().catch(() => {
      // Logged by redisClient; the retry strategy keeps trying.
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
