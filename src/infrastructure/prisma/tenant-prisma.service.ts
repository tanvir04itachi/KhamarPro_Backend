import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { PrismaService } from './prisma.service';

/** The RLS session context of one request or job (DatabaseSchema §1.3–1.4). */
export interface DbContext {
  readonly tenantId: string | null;
  readonly userId: string | null;
  readonly role: string | null;
}

/**
 * app.role of the auth service (OTP login, signup, lockout): RLS lets it find and create app_user
 * rows by mobile before a user id exists (migration 20261221000000_tenancy). Server code sets it;
 * it is not a member role, so it can never come from a token or a request.
 */
export const AUTH_DB_ROLE = 'AUTH';

/**
 * The context of the relay, the scheduler and the cleanup, which work across tenants (migration
 * 20261230210000_queues says which tables). A job of one tenant never uses it: it runs in its tenant.
 */
export const SYSTEM_DB: DbContext = { tenantId: null, userId: null, role: 'SYSTEM' };

/** A job of one tenant: sees that tenant only, without a user. */
export const tenantJobDb = (tenantId: string): DbContext => ({ tenantId, userId: null, role: null });

export type TxClient = Prisma.TransactionClient;

/** Runs at the end of a transaction, inside it, with what the transaction returns. */
export type CommitHook = (tx: TxClient, result: unknown) => Promise<void>;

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
  private readonly hooks = new AsyncLocalStorage<{ readonly hook: CommitHook; done: boolean }>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs `write`, a service call that makes one transaction, and lets `hook` add rows to that same
   * transaction: both are saved or neither. The hook runs again when the service repeats a transaction that
   * was rolled back (createOnce).
   */
  async withCommitHook<T>(hook: CommitHook, write: () => Promise<T>): Promise<T> {
    return this.hooks.run({ hook, done: false }, write);
  }

  /**
   * A transaction of its own, also within `withCommitHook`: for what has to be saved although the write
   * was refused. The hook does not see it.
   */
  runApart<T>(ctx: DbContext, fn: (tx: TxClient) => Promise<T>): Promise<T> {
    return this.hooks.exit(() => this.run(ctx, fn));
  }

  async run<T>(ctx: DbContext, fn: (tx: TxClient) => Promise<T>, options: RunOptions = {}): Promise<T> {
    const pending = this.hooks.getStore();
    // A second transaction would be saved without the hook's rows, or the hook would run twice.
    if (pending?.done) throw new Error('withCommitHook: the call makes more than one transaction');
    const value = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT set_config('app.tenant_id', ${ctx.tenantId ?? ''}, true),
                 set_config('app.user_id',   ${ctx.userId ?? ''}, true),
                 set_config('app.role',      ${ctx.role ?? ''}, true)`;
        const result = await fn(tx);
        if (pending) await pending.hook(tx, result);
        return result;
      },
      {
        timeout: options.timeoutMs ?? 10_000,
        ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
      },
    );
    if (pending) pending.done = true;
    return value;
  }
}
