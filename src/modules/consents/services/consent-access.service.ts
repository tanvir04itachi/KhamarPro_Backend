import { Inject, Injectable } from '@nestjs/common';
import { type ConsentScope } from '@khamarpro/shared';

import {
  type ConsentAccess,
  type ConsentNeed,
  type ConsentPort,
  type RequestContext,
  toDbContext,
} from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { consentStatus } from '../domain/consent.rules';
import { tenantOf } from '../domain/tenant-of';
import { ConsentsRepository } from '../repositories/consents.repository';

/** Whether a farm shares something with the caller's tenant (BR-10). */
@Injectable()
export class ConsentAccessService implements ConsentPort {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly consents: ConsentsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** What farms share with a partner now, by farm tenant. */
  liveScopes(
    tx: TxClient,
    partnerTenantId: string,
    farmerTenantIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly ConsentScope[]>> {
    return this.consents.liveScopes(tx, partnerTenantId, farmerTenantIds, this.clock.now());
  }

  async require(ctx: RequestContext, need: ConsentNeed): Promise<ConsentAccess> {
    const { grantorTenantId, scope, farmId } = need;
    const consent = await this.db.run(toDbContext(ctx), (tx) =>
      this.consents.latestFor(tx, tenantOf(ctx), grantorTenantId),
    );
    const status = consent && consentStatus(consent, this.clock.now());
    if (status === 'REVOKED') throw new DomainError('CONSENT_REVOKED');
    // The same answer for a farm that does not exist, so nobody can try out ids.
    if (
      !consent ||
      status !== 'ACTIVE' ||
      !consent.scopes.includes(scope) ||
      (farmId && consent.farmIds && !consent.farmIds.includes(farmId))
    ) {
      throw new DomainError('CONSENT_REQUIRED', [{ issue: 'scope', scope }]);
    }
    return { consentId: consent.id, grantorTenantId, scopes: consent.scopes, farmIds: consent.farmIds };
  }
}
