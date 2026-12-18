import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { PrismaService } from './prisma.service';

/** The RLS session context of one request or job (DatabaseSchema §1.3–1.4). */
export interface DbContext {
  readonly tenantId: string | null;
  readonly userId: string | null;
  readonly role: string | null;
}

export type TxClient = Prisma.TransactionClient;

export interface RunOptions {
  readonly timeoutMs?: number;
  readonly isolationLevel?: Prisma.TransactionIsolationLevel;
}

/**
 * Runs a callback inside one transaction after setting app.tenant_id, app.user_id and app.role with
 * set_config(…, true). The settings are transaction-local, which is safe with Supavisor transaction
 * pooling; session-level SET is never used (DatabaseSchema §1.4, MasterAIContextPrompt).
 */
@Injectable()
export class TenantPrismaService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(ctx: DbContext, fn: (tx: TxClient) => Promise<T>, options: RunOptions = {}): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT set_config('app.tenant_id', ${ctx.tenantId ?? ''}, true),
                 set_config('app.user_id',   ${ctx.userId ?? ''}, true),
                 set_config('app.role',      ${ctx.role ?? ''}, true)`;
        return fn(tx);
      },
      {
        timeout: options.timeoutMs ?? 10_000,
        ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
      },
    );
  }
}
