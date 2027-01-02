import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { type ConsentScope } from '@khamarpro/shared';

import { type TxClient } from '../../../infrastructure/prisma';
import { type FeedRange, inFeedRange } from '../../sync';

export interface ConsentRow {
  readonly id: string;
  readonly tenantId: string;
  readonly granteeTenantId: string;
  readonly granteeName: string;
  readonly granteeType: string;
  readonly scopes: readonly ConsentScope[];
  /** Null: every farm. */
  readonly farmIds: readonly string[] | null;
  readonly method: string;
  readonly grantedAt: Date;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
  readonly version: number;
}

const WITH_GRANTEE = { grantee: { select: { name: true } } } as const;
type ConsentRecord = Prisma.ConsentGetPayload<{ include: typeof WITH_GRANTEE }>;

const toRow = (c: ConsentRecord): ConsentRow => ({
  id: c.id,
  tenantId: c.tenantId,
  granteeTenantId: c.granteeTenantId,
  granteeName: c.grantee.name,
  granteeType: c.granteeType,
  // The CHECK constraint keeps to the values of the enum.
  scopes: c.scopes as ConsentScope[],
  farmIds: c.allFarms ? null : c.farmIds,
  method: c.method,
  grantedAt: c.grantedAt,
  expiresAt: c.expiresAt,
  revokedAt: c.revokedAt,
  version: c.version,
});

const farmColumns = (farmIds: readonly string[] | null): { allFarms: boolean; farmIds: string[] } => ({
  allFarms: farmIds === null,
  farmIds: [...(farmIds ?? [])],
});

/** consent access. The farm and the partner both read a row; only the farm writes it. */
@Injectable()
export class ConsentsRepository {
  /** What the farm shares or has shared, newest first. */
  async list(db: TxClient, tenantId: string): Promise<ConsentRow[]> {
    const rows = await db.consent.findMany({
      where: { tenantId },
      include: WITH_GRANTEE,
      orderBy: [{ grantedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toRow);
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<ConsentRow | null> {
    const c = await db.consent.findFirst({ where: { tenantId, id }, include: WITH_GRANTEE });
    return c && toRow(c);
  }

  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM consent WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  /** The one consent between the two that was not revoked; it may have expired. */
  async open(db: TxClient, tenantId: string, granteeTenantId: string): Promise<ConsentRow | null> {
    const c = await db.consent.findFirst({
      where: { tenantId, granteeTenantId, revokedAt: null },
      include: WITH_GRANTEE,
    });
    return c && toRow(c);
  }

  /** As the partner sees it: the consent that was not revoked, else the last one, of an open farm tenant. */
  async latestFor(
    db: TxClient,
    granteeTenantId: string,
    tenantId: string,
  ): Promise<Omit<ConsentRow, 'granteeName'> | null> {
    const c = await db.consent.findFirst({
      where: { tenantId, granteeTenantId, tenant: { status: { in: ['ACTIVE', 'DELETION_PENDING'] } } },
      include: WITH_GRANTEE,
      orderBy: { revokedAt: { sort: 'desc', nulls: 'first' } },
    });
    return c && toRow(c);
  }

  async liveScopes(
    db: TxClient,
    granteeTenantId: string,
    tenantIds: readonly string[],
    now: Date,
  ): Promise<ReadonlyMap<string, readonly ConsentScope[]>> {
    const rows = await db.consent.findMany({
      where: {
        granteeTenantId,
        tenantId: { in: [...tenantIds] },
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { tenantId: true, scopes: true },
    });
    return new Map(rows.map((c) => [c.tenantId, c.scopes as ConsentScope[]]));
  }

  async changes(
    db: TxClient,
    range: FeedRange,
  ): Promise<{ readonly seq: bigint; readonly consent: ConsentRow }[]> {
    const rows = await db.consent.findMany({
      where: inFeedRange(range),
      include: WITH_GRANTEE,
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((c) => ({ seq: c.syncSeq, consent: toRow(c) }));
  }

  async create(
    db: TxClient,
    consent: {
      readonly id: string;
      readonly tenantId: string;
      readonly granteeTenantId: string;
      readonly granteeType: string;
      readonly scopes: readonly ConsentScope[];
      readonly farmIds: readonly string[] | null;
      readonly method: string;
      readonly grantedBy: string;
      readonly grantedAt: Date;
    },
  ): Promise<ConsentRow> {
    const { farmIds, scopes, ...data } = consent;
    return toRow(
      await db.consent.create({
        data: { ...data, scopes: [...scopes], ...farmColumns(farmIds) },
        include: WITH_GRANTEE,
      }),
    );
  }

  async update(
    db: TxClient,
    id: string,
    data: { readonly scopes: readonly ConsentScope[]; readonly farmIds: readonly string[] | null },
  ): Promise<ConsentRow> {
    return toRow(
      await db.consent.update({
        where: { id },
        data: { scopes: [...data.scopes], ...farmColumns(data.farmIds) },
        include: WITH_GRANTEE,
      }),
    );
  }

  async revoke(db: TxClient, id: string, by: string, at: Date): Promise<ConsentRow> {
    return toRow(
      await db.consent.update({
        where: { id },
        data: { revokedAt: at, revokedBy: by },
        include: WITH_GRANTEE,
      }),
    );
  }

  /** Tells the devices of the partner to delete what they hold of this farm (SyncProtocol §5). */
  async markRevoked(
    db: TxClient,
    marker: {
      readonly id: string;
      readonly granteeTenantId: string;
      readonly grantorTenantId: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    // createMany: the farm may write a marker but not read it, so nothing can be returned.
    await db.revocationMarker.createMany({ data: [marker] });
  }
}
