import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { DomainError } from '../../shared/errors/domain-error';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService, withTimeout } from '../redis/redis.service';

/** One dependency check run by /health and /ready. */
export interface HealthCheck {
  readonly name: string;
  check(): Promise<void>;
}

export const HEALTH_CHECKS = Symbol('HEALTH_CHECKS');

export type CheckStatus = 'up' | 'down';

export interface HealthReport {
  readonly status: 'ok';
  readonly version: string;
  readonly env: string;
  readonly pdfRenderer: string;
  readonly otpMode: string;
  readonly checks: Readonly<Record<string, CheckStatus>>;
}

const CHECK_TIMEOUT_MS = 3_000;

/** `SELECT 1` keeps the Supabase project from pausing when UptimeRobot pings /health (FreeTierDeployment §8). */
export function databaseCheck(prisma: PrismaService): HealthCheck {
  return { name: 'database', check: async () => void (await prisma.$queryRaw`SELECT 1`) };
}

export function redisCheck(redis: RedisService): HealthCheck {
  return { name: 'redis', check: () => redis.ping(CHECK_TIMEOUT_MS) };
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(HEALTH_CHECKS) private readonly checks: readonly HealthCheck[],
  ) {}

  /**
   * Runs every check in parallel. All up → report; any down → 503 SERVICE_UNAVAILABLE whose details
   * name the failed checks (APIEndpoint §2, Doc 1.2). No internal error text reaches the client.
   */
  async report(): Promise<HealthReport> {
    const results = await Promise.all(
      this.checks.map(async (c) => {
        try {
          await withTimeout(c.check(), CHECK_TIMEOUT_MS, `${c.name} check timed out`);
          return [c.name, 'up'] as const;
        } catch {
          return [c.name, 'down'] as const;
        }
      }),
    );
    const failed = results.filter(([, s]) => s === 'down').map(([name]) => name);
    if (failed.length > 0) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        failed.map((name) => ({ field: name, issue: 'down' })),
      );
    }
    return {
      status: 'ok',
      version: this.config.version,
      env: this.config.appEnv,
      pdfRenderer: this.config.pdfRenderer,
      otpMode: this.config.otpMode,
      checks: Object.fromEntries(results),
    };
  }
}
