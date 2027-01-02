import { Inject, Injectable } from '@nestjs/common';

import { type Principal, type RequestContext, toDbContext } from '../../../common/auth';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { AUTH_DB_ROLE, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { SMS_PORT, type SmsPort } from '../../../integrations/sms';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import {
  AuthService,
  hashToken,
  type JoinSignupInput,
  type LoginResult,
  randomToken,
  type TenantSummary,
} from '../../identity';
import { farmAssignments } from '../domain/farm-assignment';
import {
  canInvite,
  INVITATION_TOKEN_PREFIX,
  type InvitableRole,
  INVITATIONS_PER_DAY,
  invitationExpiry,
  invitationLink,
  invitationSms,
  invitationState,
} from '../domain/invitation.rules';
import { type TeamMemberResponse } from '../dto/users.dto';
import { InvitationsRepository } from '../repositories/invitations.repository';
import { MembersRepository, OPEN_TENANT_STATUSES } from '../repositories/members.repository';
import { assertFarmsExist } from './assert-farms-exist';
import { invitationView } from './members.service';

export interface NewInvitation {
  readonly mobile: string;
  readonly role: InvitableRole;
  readonly farmIds: readonly string[];
  readonly unitIds?: readonly string[];
  readonly canViewFinance?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Invitations (FR-USR-03, wireframes M-14, W-12): the owner invites a number with a role and farms;
 * the SMS carries a 7-day link. A registered number accepts while signed in; a new number signs up
 * through the link and joins the tenant without creating one. The token is stored only as a hash.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly invitations: InvitationsRepository,
    private readonly members: MembersRepository,
    private readonly auth: AuthService,
    private readonly directory: FarmDirectoryService,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(ctx: RequestContext, dto: NewInvitation): Promise<TeamMemberResponse> {
    const tenantId = ctx.tenantId;
    if (!tenantId) throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    if (!canInvite(ctx.tenantType, dto.role)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'role', issue: 'otherTenantType' }]);
    }
    if (dto.canViewFinance && dto.role !== 'MANAGER') {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'canViewFinance', issue: 'managerOnly' }]);
    }
    const now = this.clock.now();
    const token = randomToken(INVITATION_TOKEN_PREFIX);
    const farmIds = [...new Set(dto.farmIds.map((id) => id.toLowerCase()))];
    const unitIds = [...new Set((dto.unitIds ?? []).map((id) => id.toLowerCase()))];

    const created = await this.db.run(toDbContext(ctx), async (tx) => {
      await this.invitations.lockTenant(tx, tenantId);
      if (
        (await this.invitations.countSince(tx, tenantId, new Date(now.getTime() - DAY_MS))) >=
        INVITATIONS_PER_DAY
      ) {
        throw new DomainError('RATE_LIMITED', [{ issue: 'invitationsPerDay', limit: INVITATIONS_PER_DAY }]);
      }
      const member = await this.members.memberByMobile(tx, tenantId, dto.mobile);
      if (member?.status === 'ACTIVE') {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'alreadyMember' }]);
      }
      if (await this.invitations.pendingFor(tx, tenantId, dto.mobile, now)) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'alreadyInvited' }]);
      }
      await assertFarmsExist(this.directory, tx, tenantId, farmIds);
      const places = await this.directory.unitPlaces(tx, tenantId, unitIds);
      const misplaced = unitIds.filter((id) => {
        const place = places.get(id);
        return !place || place.deleted || !farmIds.includes(place.farmId);
      });
      if (misplaced.length > 0) {
        throw new DomainError('VALIDATION_FAILED', [
          { field: 'unitIds', issue: 'notInFarms', ids: misplaced },
        ]);
      }
      const tenant = await this.members.tenant(tx, tenantId);
      if (!tenant) throw new DomainError('NOT_FOUND');
      const invitation = await this.invitations.create(tx, {
        id: uuid7(now.getTime()),
        tenantId,
        mobile: dto.mobile,
        role: dto.role,
        farmIds,
        unitIds,
        canViewFinance: dto.canViewFinance ?? false,
        tokenHash: hashToken(token),
        expiresAt: invitationExpiry(now),
        createdBy: ctx.userId,
        createdAt: now,
      });
      return { view: invitationView(invitation, places), tenantName: tenant.name };
    });

    // Sent after commit, as OTPs are: a failed send leaves an invitation the owner can see and resend.
    await this.sms.send({
      to: dto.mobile,
      purpose: 'INVITATION',
      text: invitationSms(created.tenantName, invitationLink(this.config.env.WEB_APP_URL, token)),
    });
    return created.view;
  }

  /** POST /invitations/{token}/accept by a signed-in user whose number was invited. */
  async accept(principal: Principal, token: string): Promise<TenantSummary> {
    const now = this.clock.now();
    return this.db.run({ tenantId: null, userId: principal.userId, role: AUTH_DB_ROLE }, async (tx) => {
      const user = await tx.appUser.findUnique({
        where: { id: principal.userId },
        select: { id: true, mobile: true },
      });
      if (!user) throw new DomainError('UNAUTHENTICATED');
      return this.acceptInTx(tx, token, user, now);
    });
  }

  /** POST /invitations/{token}/signup: a new number creates its account and joins in one step. */
  async signup(token: string, input: JoinSignupInput): Promise<LoginResult> {
    const now = this.clock.now();
    return this.auth.signupAndJoin(input, (tx, user) => this.acceptInTx(tx, token, user, now));
  }

  /**
   * Runs in the auth service context: the token is the proof, so only after it matches the caller's
   * number does the transaction open the inviting tenant (app.tenant_id) to create the membership.
   * An unknown token and another number's invitation are both 404.
   */
  private async acceptInTx(
    tx: TxClient,
    token: string,
    user: { readonly id: string; readonly mobile: string },
    now: Date,
  ): Promise<TenantSummary> {
    if (!token.startsWith(INVITATION_TOKEN_PREFIX) || token.length > 128) throw new DomainError('NOT_FOUND');
    const inv = await this.invitations.getByTokenForUpdate(tx, hashToken(token));
    if (!inv || inv.mobile !== user.mobile) throw new DomainError('NOT_FOUND');
    const state = invitationState(inv, now);
    if (state === 'ACCEPTED') throw new DomainError('VALIDATION_FAILED', [{ field: 'token', issue: 'used' }]);
    if (state === 'EXPIRED')
      throw new DomainError('VALIDATION_FAILED', [{ field: 'token', issue: 'expired' }]);

    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${inv.tenantId}, true)`;
    const tenant = await this.members.tenant(tx, inv.tenantId);
    if (!tenant || !OPEN_TENANT_STATUSES.includes(tenant.status)) throw new DomainError('NOT_FOUND');

    const existing = await this.members.member(tx, inv.tenantId, user.id);
    const role = existing?.status === 'ACTIVE' ? existing.role : inv.role;
    if (existing?.status !== 'ACTIVE') {
      // A farm or unit deleted since the invitation is left out.
      const live = await this.directory.liveFarmIds(tx, inv.tenantId, inv.farmIds);
      const places = await this.directory.unitPlaces(tx, inv.tenantId, inv.unitIds);
      await this.members.join(tx, {
        membershipId: uuid7(now.getTime()),
        tenantId: inv.tenantId,
        userId: user.id,
        role: inv.role,
        canViewFinance: inv.canViewFinance,
        invitedBy: inv.createdBy,
        farms: farmAssignments(
          inv.farmIds.filter((id) => live.has(id)),
          inv.unitIds,
          places,
        ),
        joinedAt: now,
        newId: () => uuid7(now.getTime()),
      });
    }
    await this.invitations.markAccepted(tx, inv.id, now);
    return { id: tenant.id, type: tenant.type, name: tenant.name, role };
  }
}
