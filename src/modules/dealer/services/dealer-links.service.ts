import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type ConsentScope } from '@khamarpro/shared';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { SYSTEM_DB, tenantJobDb, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { SMS_PORT, type SmsPort } from '../../../integrations/sms';
import { owedBy } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  ConsentAccessService,
  type ConsentDecision,
  ConsentLifecycleService,
  ConsentRequestsService,
} from '../../consents';
import { AccountsService } from '../../identity';
import { dealerOf } from '../domain/dealer-of';
import { assertMayAskAgain, daySince, linkSms } from '../domain/link.rules';
import {
  type DealerLinkResponse,
  type FarmerViewResponse,
  type InviteFarmerDto,
  type ListLinksQuery,
  type SharedBatchResponse,
} from '../dto/link.dto';
import { DealerLedgerRepository } from '../repositories/dealer-ledger.repository';
import { DealerLinksRepository, type LinkRow } from '../repositories/dealer-links.repository';
import { SharedFarmRepository } from '../repositories/shared-farm.repository';

const LINKS_PER_DAY = 20;
const MAX_DEALERS = 200;
const ASKED_BY_DEFAULT: readonly ConsentScope[] = ['BATCH_STATUS', 'MORTALITY', 'ALERTS'];
const STATUS_AFTER = { ACCEPTED: 'ACTIVE', DECLINED: 'DECLINED', REVOKED: 'REVOKED' } as const;

/** Farmers of a dealer: asking them, and what came of it (FR-DLR-02, UC-08; wireframes D-02, D-04). */
@Injectable()
export class DealerLinksService implements OnModuleInit {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly links: DealerLinksRepository,
    private readonly ledger: DealerLedgerRepository,
    private readonly farms: SharedFarmRepository,
    private readonly requests: ConsentRequestsService,
    private readonly consents: ConsentAccessService,
    private readonly lifecycle: ConsentLifecycleService,
    private readonly accounts: AccountsService,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.lifecycle.register((tx, decision) => this.decided(tx, decision));
  }

  async list(ctx: RequestContext, query: ListLinksQuery): Promise<Page<DealerLinkResponse>> {
    const dealerTenantId = dealerOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.links.page(tx, { dealerTenantId, status: query.status }, limit, after);
      const page = toPage(rows, limit, (l) => ({ key: l.createdAt.toISOString(), id: l.id }));
      return { ...page, items: await this.views(tx, dealerTenantId, page.items) };
    });
  }

  /** A farmer who said no or stopped sharing is asked again on the same link, with its account. */
  async invite(ctx: RequestContext, dto: InviteFarmerDto): Promise<DealerLinkResponse> {
    const dealerTenantId = dealerOf(ctx);
    if ((await this.accounts.findUserIdByMobile(dto.mobile)) === ctx.userId) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'self' }]);
    }
    const farmerTenantId = await this.accounts.ownedFarmTenant(dto.mobile);
    const now = this.clock.now();
    const asked = {
      farmerName: dto.farmerName.trim(),
      requestedScopes: dto.requestedScopes ?? ASKED_BY_DEFAULT,
      invitedBy: ctx.userId,
      smsSentAt: now,
    };
    const link = await this.db.run(toDbContext(ctx), async (tx) => {
      await this.links.lockInvitations(tx, dealerTenantId);
      const old = await this.links.findInvited(tx, dealerTenantId, dto.mobile, farmerTenantId);
      if (old?.status === 'PENDING' || old?.status === 'ACTIVE') {
        const issue = old.status === 'ACTIVE' ? 'alreadyLinked' : 'alreadyInvited';
        throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue, linkId: old.id }]);
      }
      if (old) assertMayAskAgain(old, now);
      await this.assertWithinDay(tx, dealerTenantId, now);
      const id = old?.id ?? uuid7(now.getTime());
      if (old) {
        await this.links.askAgain(tx, id, { ...asked, farmerTenantId: old.farmerTenantId });
      } else {
        const invited = { id, dealerTenantId, invitedMobile: dto.mobile, createdAt: now };
        await this.links.create(tx, { ...asked, ...invited, farmerTenantId });
      }
      const farm = old?.farmerTenantId ?? farmerTenantId;
      if (farm) await this.requests.request(tx, ctx, { farmerTenantId: farm, scopes: asked.requestedScopes });
      return this.own(tx, dealerTenantId, id);
    });
    await this.send(link, dto.mobile);
    return this.viewOf(ctx, link);
  }

  /** The SMS again. The number may have a farm by now; then its owner gets the question too. */
  async resend(ctx: RequestContext, id: string): Promise<DealerLinkResponse> {
    const dealerTenantId = dealerOf(ctx);
    const { mobile } = await this.db.run(toDbContext(ctx), (tx) => this.own(tx, dealerTenantId, id));
    const registered = await this.accounts.ownedFarmTenant(mobile);
    const now = this.clock.now();
    const link = await this.db.run(toDbContext(ctx), async (tx) => {
      await this.links.lockInvitations(tx, dealerTenantId);
      const old = await this.own(tx, dealerTenantId, id);
      if (old.status !== 'PENDING') {
        throw new DomainError('VALIDATION_FAILED', [
          { field: 'linkId', issue: 'notPending', status: old.status },
        ]);
      }
      assertMayAskAgain(old, now);
      await this.assertWithinDay(tx, dealerTenantId, now);
      const { farmerName, requestedScopes, farmerTenantId } = old;
      const asked = { farmerName, requestedScopes, invitedBy: ctx.userId, smsSentAt: now };
      await this.links.askAgain(tx, id, { ...asked, farmerTenantId });
      if (!farmerTenantId && registered) await this.connect(tx, old, registered);
      return this.own(tx, dealerTenantId, id);
    });
    await this.send(link, mobile);
    return this.viewOf(ctx, link);
  }

  /** After a sign-up: the dealers that invited the number before now ask its farm. */
  async signedUp(farmerTenantId: string): Promise<void> {
    const mobiles = await this.accounts.ownerMobiles(farmerTenantId);
    if (mobiles.length === 0) return;
    const waiting = await this.db.run(SYSTEM_DB, (tx) => this.links.waitingFor(tx, mobiles));
    for (const { id, dealerTenantId } of waiting) {
      await this.db.run(tenantJobDb(dealerTenantId), async (tx) => {
        await this.links.lockInvitations(tx, dealerTenantId);
        const link = await this.links.find(tx, dealerTenantId, id);
        if (link && !link.farmerTenantId) await this.connect(tx, link, farmerTenantId);
      });
    }
  }

  /** What the farm shares about itself (D-04). */
  async farmer(ctx: RequestContext, id: string): Promise<FarmerViewResponse> {
    const { link, farmerTenantId, scopes } = await this.shared(ctx, id, 'LEDGER_SELF');
    return this.db.run(toDbContext(ctx), async (tx) => {
      const balance = (await this.ledger.balances(tx, [id])).get(id) ?? '0.00';
      const alerts = scopes.includes('ALERTS') ? await this.farms.alerts(tx, farmerTenantId) : null;
      return {
        linkId: id,
        farmerName: link.farmerName,
        businessName: (await this.farms.farmName(tx, farmerTenantId)) ?? link.farmerName,
        mobile: link.mobile,
        scopes,
        balance,
        owedBy: owedBy(balance),
        alerts:
          alerts?.map(({ firstSeenAt, ...a }) => ({ ...a, firstSeenAt: firstSeenAt.toISOString() })) ?? null,
      };
    });
  }

  async batches(ctx: RequestContext, id: string): Promise<SharedBatchResponse[]> {
    const { farmerTenantId } = await this.shared(ctx, id, 'BATCH_STATUS');
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.farms.batches(tx, farmerTenantId));
    return rows.map(({ startDate, mortalityPct, ...b }) => ({
      ...b,
      startDate: startDate.toISOString().slice(0, 10),
      mortalityPct: mortalityPct?.toFixed(2) ?? null,
    }));
  }

  /** The dealers of a farm with what is owed; the farm side of the same links. */
  async ofFarmer(
    ctx: RequestContext,
    farmerTenantId: string,
  ): Promise<{ readonly link: LinkRow; readonly balance: string }[]> {
    return this.db.run(toDbContext(ctx), async (tx) => {
      const links = await this.links.ofFarmer(tx, farmerTenantId, MAX_DEALERS);
      const balances = await this.ledger.balances(
        tx,
        links.map((l) => l.id),
      );
      return links.map((link) => ({ link, balance: balances.get(link.id) ?? '0.00' }));
    });
  }

  /** For other records of the farm, in its context: a dealer it works with now. */
  async assertActive(tx: TxClient, farmerTenantId: string, id: string, field: string): Promise<void> {
    const link = await this.links.find(tx, farmerTenantId, id);
    if (link?.farmerTenantId !== farmerTenantId) {
      throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notFound' }]);
    }
    if (link.status !== 'ACTIVE') {
      throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notActive', status: link.status }]);
    }
  }

  /** In the transaction and the context of the farm. Other partners than dealers have no link. */
  private async decided(tx: TxClient, decision: ConsentDecision): Promise<void> {
    const { farmerTenantId, partnerTenantId, outcome, at } = decision;
    const link = await this.links.between(tx, partnerTenantId, farmerTenantId);
    if (!link) return;
    const first = outcome === 'ACCEPTED' && !link.linkedAt ? { linkedAt: at } : {};
    await this.links.setStatus(tx, link.id, { status: STATUS_AFTER[outcome], ...first });
  }

  private async connect(tx: TxClient, link: LinkRow, farmerTenantId: string): Promise<void> {
    const { dealerTenantId: tenantId, invitedBy: userId, requestedScopes: scopes } = link;
    // Another number of the same farm may be linked already.
    if (await this.links.between(tx, tenantId, farmerTenantId)) return;
    await this.links.connect(tx, link.id, farmerTenantId);
    await this.requests.request(tx, { tenantId, tenantType: 'DEALER', userId }, { farmerTenantId, scopes });
  }

  private async assertWithinDay(tx: TxClient, dealerTenantId: string, now: Date): Promise<void> {
    if ((await this.links.countAskedSince(tx, dealerTenantId, daySince(now))) >= LINKS_PER_DAY) {
      throw new DomainError('RATE_LIMITED', [{ issue: 'invitationsPerDay', limit: LINKS_PER_DAY }]);
    }
  }

  private async own(tx: TxClient, dealerTenantId: string, id: string): Promise<LinkRow> {
    const link = await this.links.find(tx, dealerTenantId, id);
    if (!link) throw new DomainError('NOT_FOUND');
    return link;
  }

  /** The farm behind a link, as long as it shares `scope`. */
  private async shared(
    ctx: RequestContext,
    id: string,
    scope: ConsentScope,
  ): Promise<{
    readonly link: LinkRow;
    readonly farmerTenantId: string;
    readonly scopes: readonly ConsentScope[];
  }> {
    const dealerTenantId = dealerOf(ctx);
    const link = await this.db.run(toDbContext(ctx), (tx) => this.own(tx, dealerTenantId, id));
    const { farmerTenantId } = link;
    if (!farmerTenantId) throw new DomainError('CONSENT_REQUIRED', [{ issue: 'scope', scope }]);
    const { scopes } = await this.consents.require(ctx, { grantorTenantId: farmerTenantId, scope });
    return { link, farmerTenantId, scopes };
  }

  /** After the commit: a failed SMS leaves an invitation the dealer sees and sends again. */
  private async send(link: LinkRow, to: string): Promise<void> {
    await this.sms.send({
      to,
      purpose: 'INVITATION',
      text: linkSms(link.dealer.name, this.config.webAppUrl, link.farmerTenantId !== null),
    });
  }

  private async viewOf(ctx: RequestContext, link: LinkRow): Promise<DealerLinkResponse> {
    const views = await this.db.run(toDbContext(ctx), (tx) => this.views(tx, link.dealerTenantId, [link]));
    const [view] = views;
    if (!view) throw new DomainError('NOT_FOUND');
    return view;
  }

  private async views(
    tx: TxClient,
    dealerTenantId: string,
    links: readonly LinkRow[],
  ): Promise<DealerLinkResponse[]> {
    const balances = await this.ledger.balances(
      tx,
      links.map((l) => l.id),
    );
    const farms = links.flatMap((l) => (l.farmerTenantId ? [l.farmerTenantId] : []));
    const scopes = await this.consents.liveScopes(tx, dealerTenantId, farms);
    return links.map((l) => {
      const balance = balances.get(l.id) ?? '0.00';
      return {
        id: l.id,
        farmerName: l.farmerName,
        mobile: l.mobile,
        status: l.status,
        registered: l.farmerTenantId !== null,
        scopes: (l.farmerTenantId && scopes.get(l.farmerTenantId)) || [],
        balance,
        owedBy: owedBy(balance),
        invitedAt: l.createdAt.toISOString(),
        smsSentAt: l.smsSentAt.toISOString(),
        linkedAt: l.linkedAt?.toISOString() ?? null,
        version: l.version,
      };
    });
  }
}
