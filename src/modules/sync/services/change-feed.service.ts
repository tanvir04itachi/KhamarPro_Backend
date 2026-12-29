import { setTimeout as sleep } from 'node:timers/promises';

import { Inject, Injectable } from '@nestjs/common';
import { SYNC_DEFAULT_PAGE, SYNC_PROTOCOL_VERSION } from '@khamarpro/shared';

import {
  AUTH_PORT,
  type AuthPort,
  memberContext,
  type RequestContext,
  toDbContext,
} from '../../../common/auth';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { CatalogService } from '../../catalog';
import { decodeToken, encodeToken, scopeOf } from '../domain/sync-token';
import { type FeedChange, type SyncFeed } from '../domain/sync.types';
import {
  type PullQuery,
  type PullResponse,
  type RevokedScopeResponse,
  type StatusQuery,
  type SyncStatusResponse,
} from '../dto/sync.dto';
import { SyncRepository } from '../repositories/sync.repository';
import { plainRow } from './plain-row';
import { SyncRegistryService } from './sync-registry.service';

/** Writers hold the feed lock for one short transaction; TenantPrismaService ends them after 10 s. */
const WAIT_STEP_MS = 25;
const WAIT_STEPS = 400;

interface Scope {
  readonly tenants: readonly RequestContext[];
  readonly ended: readonly string[];
  readonly hash: string;
}

interface Found {
  readonly feed: SyncFeed;
  readonly ctx: RequestContext;
  readonly change: FeedChange;
}

/** Everything the user may see that changed after a token (SyncProtocol §5, FR-SYN-04). */
@Injectable()
export class ChangeFeedService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly repository: SyncRepository,
    private readonly registry: SyncRegistryService,
    private readonly catalog: CatalogService,
    @Inject(AUTH_PORT) private readonly auth: AuthPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async pull(caller: RequestContext, query: PullQuery): Promise<PullResponse> {
    const scope = await this.scope(caller);
    const limit = query.limit ?? SYNC_DEFAULT_PAGE;
    const upTo = await this.settledSeq(scope);
    const { after, fullResync } = this.start(query.since, scope, upTo);

    const { found, hasMore } = await this.collect(scope, after, upTo, limit);
    const seq = hasMore ? (found.at(-1)?.change.seq ?? upTo) : upTo;
    return {
      changes: found.map(({ feed, ctx, change }) => ({
        entity: feed.entity,
        id: change.id,
        op: change.row ? 'UPSERT' : 'DELETE',
        version: change.version,
        seq: Number(change.seq),
        ...(change.row ? { row: plainRow(ctx, change.row) } : {}),
      })),
      nextToken: encodeToken({ seq, scope: scope.hash }),
      hasMore,
      fullResync,
      revokedScopes: await this.revoked(scope, after, seq, fullResync),
      catalogVersion: (await this.catalog.version()).version,
      minAppVersion: this.config.minAppVersion,
    };
  }

  async status(caller: RequestContext, query: StatusQuery): Promise<SyncStatusResponse> {
    const { fullResync } = this.start(query.since, await this.scope(caller), await this.repository.lastSeq());
    return {
      serverTime: this.clock.now().toISOString(),
      protocolVersion: SYNC_PROTOCOL_VERSION,
      minAppVersion: this.config.minAppVersion,
      catalogVersion: (await this.catalog.version()).version,
      fullResyncRequired: fullResync,
    };
  }

  private async scope(caller: RequestContext): Promise<Scope> {
    const { userId, sessionId, deviceId } = caller;
    const principal = { userId, sessionId, deviceId };
    const { members, ended } = await this.auth.tenants(principal);
    const tenants = members.map((m) => memberContext(principal, m, caller.lang));
    const entities = this.registry.allFeeds().map((f) => f.entity);
    return { tenants, ended, hash: scopeOf(tenants, entities) };
  }

  /** From the beginning when the access changed, or when the database is older than the token. */
  private start(
    since: string | undefined,
    scope: Scope,
    lastSeq: bigint,
  ): { readonly after: bigint; readonly fullResync: boolean } {
    if (since === undefined || since === '0') return { after: 0n, fullResync: false };
    const token = decodeToken(since);
    if (!token) throw new DomainError('VALIDATION_FAILED', [{ field: 'since', issue: 'invalid' }]);
    const fits = token.scope === scope.hash && token.seq <= lastSeq;
    return fits ? { after: token.seq, fullResync: false } : { after: 0n, fullResync: true };
  }

  /**
   * A number up to which every row is committed. Rows get their number before they are committed, so the
   * transactions that were open when the number was read must end first (migration 20261229120000_sync).
   */
  private async settledSeq(scope: Scope): Promise<bigint> {
    const seq = await this.repository.lastSeq();
    let busy = scope.tenants.flatMap((t) => (t.tenantId ? [t.tenantId] : []));
    for (let step = 0; step < WAIT_STEPS; step += 1) {
      busy = await this.repository.busyTenants(busy);
      if (busy.length === 0) return seq;
      await sleep(WAIT_STEP_MS);
    }
    throw new DomainError('TEMPORARY_UNAVAILABLE');
  }

  /** The first `limit` changes of all tenants and entities together, in feed order. */
  private async collect(
    scope: Scope,
    after: bigint,
    last: bigint,
    limit: number,
  ): Promise<{ readonly found: readonly Found[]; readonly hasMore: boolean }> {
    let found: Found[] = [];
    // Once there is more than a page, later entities only need to look below its end.
    let upTo = last;
    for (const ctx of scope.tenants) {
      const { tenantId } = ctx;
      if (!tenantId) continue;
      await this.db.run(toDbContext(ctx), async (tx) => {
        for (const feed of this.registry.allFeeds()) {
          if (!ctx.capabilities.has(feed.capability)) continue;
          const changes = await feed.changes(tx, ctx, { tenantId, after, upTo, limit: limit + 1 });
          found = [...found, ...changes.map((change) => ({ feed, ctx, change }))]
            .sort((a, b) => (a.change.seq < b.change.seq ? -1 : 1))
            .slice(0, limit + 1);
          if (found.length > limit) upTo = found[limit]?.change.seq ?? upTo;
        }
      });
    }
    return { found: found.slice(0, limit), hasMore: found.length > limit };
  }

  private async revoked(
    scope: Scope,
    after: bigint,
    upTo: bigint,
    fullResync: boolean,
  ): Promise<RevokedScopeResponse[]> {
    const revoked = new Map<string, RevokedScopeResponse['reason']>();
    // A change of the access always makes the token unfit, so there is nothing to tell otherwise.
    if (fullResync) for (const tenantId of scope.ended) revoked.set(tenantId, 'ACCESS_ENDED');
    if (after > 0n) {
      for (const ctx of scope.tenants) {
        const { tenantId } = ctx;
        if (!tenantId) continue;
        const grantors = await this.db.run(toDbContext(ctx), (tx) =>
          this.repository.revokedGrantors(tx, tenantId, after, upTo),
        );
        for (const id of grantors) revoked.set(id, 'CONSENT_REVOKED');
      }
    }
    return [...revoked].map(([tenantId, reason]) => ({ tenantId, reason }));
  }
}
