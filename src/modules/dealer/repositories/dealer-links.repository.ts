import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { type ConsentScope, type DealerLinkStatus } from '@khamarpro/shared';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inTwoPartyFeedRange } from '../../sync';

const WITH_DEALER = {
  dealer: { select: { name: true, district: true, upazila: true } },
} satisfies Prisma.DealerLinkInclude;
type LinkRecord = Prisma.DealerLinkGetPayload<{ include: typeof WITH_DEALER }>;

export interface LinkRow {
  readonly id: string;
  readonly dealerTenantId: string;
  readonly dealer: {
    readonly name: string;
    readonly district: string | null;
    readonly upazila: string | null;
  };
  readonly farmerTenantId: string | null;
  readonly mobile: string;
  readonly farmerName: string;
  readonly requestedScopes: readonly ConsentScope[];
  readonly status: DealerLinkStatus;
  readonly linkedAt: Date | null;
  readonly invitedBy: string;
  readonly smsSentAt: Date;
  readonly version: number;
  readonly createdAt: Date;
}

const toRow = (l: LinkRecord): LinkRow => ({
  id: l.id,
  dealerTenantId: l.dealerTenantId,
  dealer: l.dealer,
  farmerTenantId: l.farmerTenantId,
  mobile: l.invitedMobile,
  farmerName: l.farmerName,
  requestedScopes: l.requestedScopes as ConsentScope[],
  status: l.status,
  linkedAt: l.linkedAt,
  invitedBy: l.invitedBy,
  smsSentAt: l.smsSentAt,
  version: l.version,
  createdAt: l.createdAt,
});

const ofTenant = (tenantId: string) => ({
  OR: [{ dealerTenantId: tenantId }, { farmerTenantId: tenantId }],
});

export interface Invitation {
  readonly farmerTenantId: string | null;
  readonly farmerName: string;
  readonly requestedScopes: readonly ConsentScope[];
  readonly invitedBy: string;
  readonly smsSentAt: Date;
}

/** dealer_link access. Runs in the caller's RLS context: the dealer or the farm. */
@Injectable()
export class DealerLinksRepository {
  /** One invitation of a dealer at a time. */
  async lockInvitations(db: TxClient, dealerTenantId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dealer-links:${dealerTenantId}`}))`;
  }

  /** Whatever adds a line to an account or changes one takes this lock first. */
  async lockAccount(db: TxClient, linkId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dealer-ledger:${linkId}`}))`;
  }

  /** A link of the tenant, whichever side it is on. */
  async find(db: TxClient, tenantId: string, id: string): Promise<LinkRow | null> {
    const l = await db.dealerLink.findFirst({
      where: { id, ...ofTenant(tenantId) },
      include: WITH_DEALER,
    });
    return l && toRow(l);
  }

  /** The link with this number or this farm, if the dealer has one. */
  async findInvited(
    db: TxClient,
    dealerTenantId: string,
    mobile: string,
    farmerTenantId: string | null,
  ): Promise<LinkRow | null> {
    const l = await db.dealerLink.findFirst({
      where: {
        dealerTenantId,
        OR: [{ invitedMobile: mobile }, ...(farmerTenantId ? [{ farmerTenantId }] : [])],
      },
      orderBy: { createdAt: 'asc' },
      include: WITH_DEALER,
    });
    return l && toRow(l);
  }

  async between(db: TxClient, dealerTenantId: string, farmerTenantId: string): Promise<LinkRow | null> {
    const l = await db.dealerLink.findFirst({
      where: { dealerTenantId, farmerTenantId },
      include: WITH_DEALER,
    });
    return l && toRow(l);
  }

  async countAskedSince(db: TxClient, dealerTenantId: string, since: Date): Promise<number> {
    return db.dealerLink.count({ where: { dealerTenantId, smsSentAt: { gt: since } } });
  }

  async create(
    db: TxClient,
    link: Invitation & {
      readonly id: string;
      readonly dealerTenantId: string;
      readonly invitedMobile: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    await db.dealerLink.create({ data: { ...link, requestedScopes: [...link.requestedScopes] } });
  }

  /** The same farmer is asked again; the account of before stays. */
  async askAgain(db: TxClient, id: string, invitation: Invitation): Promise<void> {
    await db.dealerLink.update({
      where: { id },
      data: { ...invitation, requestedScopes: [...invitation.requestedScopes], status: 'PENDING' },
    });
  }

  /** The invited number has a farm now. */
  async connect(db: TxClient, id: string, farmerTenantId: string): Promise<void> {
    await db.dealerLink.update({ where: { id }, data: { farmerTenantId } });
  }

  async setStatus(
    db: TxClient,
    id: string,
    change: { readonly status: DealerLinkStatus; readonly linkedAt?: Date },
  ): Promise<void> {
    await db.dealerLink.update({ where: { id }, data: change });
  }

  /** As SYSTEM, across dealers: invitations of numbers that had no farm. */
  async waitingFor(
    db: TxClient,
    mobiles: readonly string[],
  ): Promise<{ readonly id: string; readonly dealerTenantId: string }[]> {
    return db.dealerLink.findMany({
      where: { invitedMobile: { in: [...mobiles] }, farmerTenantId: null },
      select: { id: true, dealerTenantId: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Newest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: { readonly dealerTenantId: string; readonly status: DealerLinkStatus | undefined },
    limit: number,
    after: CursorPosition | null,
  ): Promise<LinkRow[]> {
    const rows = await db.dealerLink.findMany({
      where: {
        dealerTenantId: filter.dealerTenantId,
        ...(filter.status ? { status: filter.status } : {}),
        ...(after ? { OR: olderThan(after) } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_DEALER,
    });
    return rows.map(toRow);
  }

  /** The dealers a farm works with, those with an account first. */
  async ofFarmer(db: TxClient, farmerTenantId: string, limit: number): Promise<LinkRow[]> {
    const rows = await db.dealerLink.findMany({
      where: { farmerTenantId },
      orderBy: [{ linkedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      include: WITH_DEALER,
    });
    return rows.map(toRow);
  }

  async changes(db: TxClient, range: FeedRange): Promise<{ readonly seq: bigint; readonly link: LinkRow }[]> {
    const rows = await db.dealerLink.findMany({
      where: inTwoPartyFeedRange(range),
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_DEALER,
    });
    return rows.map((l) => ({ seq: l.syncSeq, link: toRow(l) }));
  }
}

function olderThan(after: CursorPosition): Prisma.DealerLinkWhereInput[] {
  const createdAt = new Date(after.key);
  // The cursor is client input.
  if (Number.isNaN(createdAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: after.id } }];
}
