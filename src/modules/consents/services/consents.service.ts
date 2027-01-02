import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { checkedScopes, consentStatus, isGranteeType } from '../domain/consent.rules';
import { tenantOf } from '../domain/tenant-of';
import { type ConsentResponse, type UpdateConsentDto } from '../dto/consent.dto';
import { type ConsentRow, ConsentsRepository } from '../repositories/consents.repository';
import { ConsentLifecycleService } from './consent-lifecycle.service';
import { consentView } from './consent-views';

/** What the farm shares, and the end of it (FR-TEN-08, FR-DLR-02, NFR-SEC-10; M-119, W-74). */
@Injectable()
export class ConsentsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly consents: ConsentsRepository,
    private readonly farms: FarmDirectoryService,
    private readonly lifecycle: ConsentLifecycleService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext): Promise<ConsentResponse[]> {
    const tenantId = tenantOf(ctx);
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.consents.list(tx, tenantId));
    const now = this.clock.now();
    return rows.map((c) => consentView(c, now));
  }

  async update(
    ctx: RequestContext,
    id: string,
    dto: UpdateConsentDto,
    version: number,
  ): Promise<ConsentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const old = await this.locked(tx, tenantId, id);
      const status = consentStatus(old, now);
      if (status === 'REVOKED') throw new DomainError('CONSENT_REVOKED');
      if (status === 'EXPIRED')
        throw new DomainError('VALIDATION_FAILED', [{ field: 'id', issue: 'expired' }]);
      if (old.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: old.version },
        ]);
      }
      if (!isGranteeType(old.granteeType)) throw new DomainError('NOT_FOUND');
      const data = {
        scopes: dto.scopes ? checkedScopes('scopes', old.granteeType, dto.scopes) : old.scopes,
        farmIds: dto.farmIds === undefined ? old.farmIds : await this.checkedFarms(tx, tenantId, dto.farmIds),
      };
      const same = sameContent({ scopes: old.scopes, farmIds: old.farmIds }, data);
      return consentView(same ? old : await this.consents.update(tx, id, data), now);
    });
  }

  /** Ends the consent now. Done once: a repeated call answers with the first end. */
  async revoke(ctx: RequestContext, id: string): Promise<ConsentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const consent = await this.locked(tx, tenantId, id);
      if (consent.revokedAt) return consentView(consent, now);
      const ended = await this.end(tx, consent, ctx.userId, now);
      const partnerTenantId = consent.granteeTenantId;
      const decision = { farmerTenantId: tenantId, partnerTenantId, outcome: 'REVOKED', at: now } as const;
      await this.lifecycle.decided(tx, decision);
      return consentView(ended, now);
    });
  }

  /** Revokes, and tells the devices of the partner in the same transaction. */
  async end(tx: TxClient, consent: ConsentRow, by: string, now: Date): Promise<ConsentRow> {
    const ended = await this.consents.revoke(tx, consent.id, by, now);
    await this.consents.markRevoked(tx, {
      id: uuid7(now.getTime()),
      granteeTenantId: consent.granteeTenantId,
      grantorTenantId: consent.tenantId,
      createdAt: now,
    });
    return ended;
  }

  /** The chosen farms of the tenant, each once; null is every farm. */
  async checkedFarms(
    tx: TxClient,
    tenantId: string,
    farmIds: readonly string[] | null,
  ): Promise<readonly string[] | null> {
    if (farmIds === null) return null;
    const ids = [...new Set(farmIds.map((id) => id.toLowerCase()))].sort();
    const live = await this.farms.liveFarmIds(tx, tenantId, ids);
    const missing = ids.filter((id) => !live.has(id));
    if (missing.length > 0) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'farmIds', issue: 'notFound', ids: missing }]);
    }
    return ids;
  }

  private async locked(tx: TxClient, tenantId: string, id: string): Promise<ConsentRow> {
    await this.consents.lock(tx, tenantId, id);
    const consent = await this.consents.find(tx, tenantId, id);
    if (!consent) throw new DomainError('NOT_FOUND');
    return consent;
  }
}
