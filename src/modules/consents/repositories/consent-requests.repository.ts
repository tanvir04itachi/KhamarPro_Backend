import { Injectable } from '@nestjs/common';
import { type ConsentRequestStatus, type Prisma } from '@prisma/client';
import { type ConsentScope } from '@khamarpro/shared';

import { type TxClient } from '../../../infrastructure/prisma';

export interface ConsentRequestRow {
  readonly id: string;
  readonly tenantId: string;
  readonly requesterTenantId: string;
  readonly requesterName: string;
  readonly requesterType: string;
  readonly requestedScopes: readonly ConsentScope[];
  readonly message: string | null;
  readonly status: ConsentRequestStatus;
  readonly createdAt: Date;
}

const WITH_REQUESTER = { requester: { select: { name: true, type: true } } } as const;
type RequestRecord = Prisma.ConsentRequestGetPayload<{ include: typeof WITH_REQUESTER }>;

const toRow = (r: RequestRecord): ConsentRequestRow => ({
  id: r.id,
  tenantId: r.tenantId,
  requesterTenantId: r.requesterTenantId,
  requesterName: r.requester.name,
  requesterType: r.requester.type,
  // The CHECK constraint keeps to the values of the enum.
  requestedScopes: r.requestedScopes as ConsentScope[],
  message: r.message,
  status: r.status,
  createdAt: r.createdAt,
});

/** consent_request access: written by the partner that asks, decided by the farm. */
@Injectable()
export class ConsentRequestsRepository {
  /** Open questions to the farm, newest first. */
  async pending(db: TxClient, tenantId: string): Promise<ConsentRequestRow[]> {
    const rows = await db.consentRequest.findMany({
      where: { tenantId, status: 'PENDING' },
      include: WITH_REQUESTER,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toRow);
  }

  /** Locks a request to the farm, so it is decided once. */
  async findForDecision(db: TxClient, tenantId: string, id: string): Promise<ConsentRequestRow | null> {
    await db.$queryRaw`
      SELECT 1 FROM consent_request WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const r = await db.consentRequest.findFirst({ where: { tenantId, id }, include: WITH_REQUESTER });
    return r && toRow(r);
  }

  /** One question of a partner to a farm at a time. */
  async lockPair(db: TxClient, tenantId: string, requesterTenantId: string): Promise<void> {
    await db.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext(${`consent:${tenantId}:${requesterTenantId}`}))`;
  }

  async hasPending(db: TxClient, tenantId: string, requesterTenantId: string): Promise<boolean> {
    return (await db.consentRequest.count({ where: { tenantId, requesterTenantId, status: 'PENDING' } })) > 0;
  }

  async create(
    db: TxClient,
    request: {
      readonly id: string;
      readonly tenantId: string;
      readonly requesterTenantId: string;
      readonly requestedScopes: readonly ConsentScope[];
      readonly message: string | null;
      readonly requestedBy: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    await db.consentRequest.createMany({
      data: [{ ...request, requestedScopes: [...request.requestedScopes] }],
    });
  }

  async decide(
    db: TxClient,
    id: string,
    decision: {
      readonly status: 'ACCEPTED' | 'DECLINED';
      readonly decidedAt: Date;
      readonly decidedBy: string;
      readonly consentId?: string;
    },
  ): Promise<void> {
    await db.consentRequest.update({ where: { id }, data: decision });
  }
}
