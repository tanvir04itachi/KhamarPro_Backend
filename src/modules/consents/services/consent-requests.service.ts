import { Inject, Injectable } from '@nestjs/common';
import { type ConsentScope, shareableScopes } from '@khamarpro/shared';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { checkedScopes, consentStatus, isGranteeType } from '../domain/consent.rules';
import { tenantOf } from '../domain/tenant-of';
import {
  type AcceptConsentRequestDto,
  type ConsentRequestResponse,
  type ConsentResponse,
} from '../dto/consent.dto';
import {
  type ConsentRequestRow,
  ConsentRequestsRepository,
} from '../repositories/consent-requests.repository';
import { ConsentsRepository } from '../repositories/consents.repository';
import { ConsentLifecycleService } from './consent-lifecycle.service';
import { consentView } from './consent-views';
import { ConsentsService } from './consents.service';

export interface NewConsentRequest {
  /** The farm that is asked. */
  readonly farmerTenantId: string;
  readonly scopes: readonly ConsentScope[];
  readonly message?: string;
}

/** Who asks; a request context is one. */
export type Requester = Pick<RequestContext, 'tenantId' | 'tenantType' | 'userId'>;

/** A partner asks, the owner answers (FR-DLR-02, UC-08; M-118). */
@Injectable()
export class ConsentRequestsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly requests: ConsentRequestsRepository,
    private readonly consents: ConsentsRepository,
    private readonly sharing: ConsentsService,
    private readonly lifecycle: ConsentLifecycleService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * For the modules of the partners, which know the farm and tell its owner; there is no route for it. `tx`
   * runs in the context of the partner. One open question per farm, and none while the farm shares already:
   * the owner changes that consent instead.
   */
  async request(
    tx: TxClient,
    by: Requester,
    { farmerTenantId, scopes, message }: NewConsentRequest,
  ): Promise<{ readonly id: string }> {
    const requesterTenantId = tenantOf(by);
    const { tenantType } = by;
    if (!isGranteeType(tenantType)) {
      throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'tenantType', tenantType }]);
    }
    const requestedScopes = checkedScopes('requestedScopes', tenantType, scopes);
    const now = this.clock.now();
    await this.requests.lockPair(tx, farmerTenantId, requesterTenantId);
    const consent = await this.consents.open(tx, farmerTenantId, requesterTenantId);
    if (consent && consentStatus(consent, now) === 'ACTIVE') {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'farmerTenantId', issue: 'alreadyShared' }]);
    }
    if (await this.requests.hasPending(tx, farmerTenantId, requesterTenantId)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'farmerTenantId', issue: 'alreadyRequested' }]);
    }
    const id = uuid7(now.getTime());
    await this.requests.create(tx, {
      id,
      tenantId: farmerTenantId,
      requesterTenantId,
      requestedScopes,
      message: message?.trim() || null,
      requestedBy: by.userId,
      createdAt: now,
    });
    return { id };
  }

  async pending(ctx: RequestContext): Promise<ConsentRequestResponse[]> {
    const tenantId = tenantOf(ctx);
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.requests.pending(tx, tenantId));
    return rows.flatMap((r) =>
      isGranteeType(r.requesterType)
        ? [
            {
              id: r.id,
              requesterTenantId: r.requesterTenantId,
              requesterName: r.requesterName,
              requesterType: r.requesterType,
              requestedScopes: r.requestedScopes,
              availableScopes: shareableScopes(r.requesterType),
              message: r.message,
              createdAt: r.createdAt.toISOString(),
            },
          ]
        : [],
    );
  }

  /** The owner may take away from what was asked and add to it (M-118). */
  async accept(ctx: RequestContext, id: string, dto: AcceptConsentRequestDto): Promise<ConsentResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const request = await this.undecided(tx, tenantId, id);
      if (!isGranteeType(request.requesterType)) throw new DomainError('NOT_FOUND');
      const scopes = checkedScopes('scopes', request.requesterType, dto.scopes ?? request.requestedScopes);
      const farmIds = await this.sharing.checkedFarms(tx, tenantId, dto.farmIds ?? null);
      // Only an expired one can be left: no question is asked while a farm shares.
      const old = await this.consents.open(tx, tenantId, request.requesterTenantId);
      if (old) await this.sharing.end(tx, old, ctx.userId, now);
      const consent = await this.consents.create(tx, {
        id: uuid7(now.getTime()),
        tenantId,
        granteeTenantId: request.requesterTenantId,
        granteeType: request.requesterType,
        scopes,
        farmIds,
        method: 'ON_SCREEN',
        grantedBy: ctx.userId,
        grantedAt: now,
      });
      await this.requests.decide(tx, id, {
        status: 'ACCEPTED',
        decidedAt: now,
        decidedBy: ctx.userId,
        consentId: consent.id,
      });
      await this.told(tx, request, 'ACCEPTED', now);
      return consentView(consent, now);
    });
  }

  async decline(ctx: RequestContext, id: string): Promise<void> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    await this.db.run(toDbContext(ctx), async (tx) => {
      const request = await this.undecided(tx, tenantId, id);
      await this.requests.decide(tx, id, { status: 'DECLINED', decidedAt: now, decidedBy: ctx.userId });
      await this.told(tx, request, 'DECLINED', now);
    });
  }

  private told(
    tx: TxClient,
    { tenantId: farmerTenantId, requesterTenantId: partnerTenantId }: ConsentRequestRow,
    outcome: 'ACCEPTED' | 'DECLINED',
    at: Date,
  ): Promise<void> {
    return this.lifecycle.decided(tx, { farmerTenantId, partnerTenantId, outcome, at });
  }

  private async undecided(tx: TxClient, tenantId: string, id: string): Promise<ConsentRequestRow> {
    const request = await this.requests.findForDecision(tx, tenantId, id);
    if (!request) throw new DomainError('NOT_FOUND');
    if (request.status !== 'PENDING') {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'id', issue: 'alreadyDecided', status: request.status },
      ]);
    }
    return request;
  }
}
