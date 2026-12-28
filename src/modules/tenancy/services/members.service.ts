import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService, type UnitPlace } from '../../farms';
import { AccountsService, RecoveryService, toFarmAccess } from '../../identity';
import { farmScopeView } from '../domain/farm-access.view';
import { farmAssignments } from '../domain/farm-assignment';
import { type RecoveryCodeResponse, type TeamMemberResponse } from '../dto/users.dto';
import { InvitationsRepository, type InvitationRow } from '../repositories/invitations.repository';
import { MembersRepository, type MemberRow } from '../repositories/members.repository';

export function memberView(m: MemberRow): TeamMemberResponse {
  return {
    userId: m.userId,
    invitationId: null,
    name: m.name,
    mobile: m.mobile,
    role: m.role,
    canViewFinance: m.role === 'OWNER' || m.canViewFinance,
    status: m.status,
    farms: farmScopeView(toFarmAccess(m.role, m.farmAccess)),
    joinedAt: m.joinedAt.toISOString(),
    expiresAt: null,
  };
}

export function invitationView(
  inv: InvitationRow,
  places: ReadonlyMap<string, UnitPlace>,
): TeamMemberResponse {
  return {
    userId: null,
    invitationId: inv.id,
    name: null,
    mobile: inv.mobile,
    role: inv.role,
    canViewFinance: inv.canViewFinance,
    status: 'INVITED',
    farms: farmScopeView(toFarmAccess(inv.role, farmAssignments(inv.farmIds, inv.unitIds, places))),
    joinedAt: null,
    expiresAt: inv.expiresAt.toISOString(),
  };
}

/**
 * The team of the current tenant (FR-USR-03, FR-USR-05, FR-USR-08; wireframes W-12, M-14): members
 * and pending invitations, deactivation without deleting history, device revocation and owner-issued
 * recovery codes. A user who is not in the tenant is a 404, never a 403.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly members: MembersRepository,
    private readonly invitations: InvitationsRepository,
    private readonly accounts: AccountsService,
    private readonly recovery: RecoveryService,
    private readonly directory: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext): Promise<TeamMemberResponse[]> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const members = await this.members.members(tx, tenantId);
      const pending = await this.invitations.pending(tx, tenantId, now);
      const places = await this.directory.unitPlaces(
        tx,
        tenantId,
        pending.flatMap((inv) => inv.unitIds),
      );
      return [...members.map(memberView), ...pending.map((inv) => invitationView(inv, places))];
    });
  }

  /** The member keeps their history; only their access to this tenant ends (FR-USR-05). */
  async deactivate(ctx: RequestContext, userId: string): Promise<TeamMemberResponse> {
    return this.setStatus(ctx, userId, 'DEACTIVATED');
  }

  async reactivate(ctx: RequestContext, userId: string): Promise<TeamMemberResponse> {
    return this.setStatus(ctx, userId, 'ACTIVE');
  }

  /** Signs one of a member's devices out (lost or shared phone). */
  async revokeDevice(ctx: RequestContext, userId: string, deviceId: string): Promise<void> {
    await this.requireMember(ctx, userId);
    if (!(await this.accounts.revokeDevice(userId, deviceId))) throw new DomainError('NOT_FOUND');
  }

  /** An 8-character code, valid 10 minutes, for a member who cannot receive the SMS (AC-22). */
  async issueRecoveryCode(ctx: RequestContext, userId: string): Promise<RecoveryCodeResponse> {
    const tenantId = this.tenant(ctx);
    if (userId.toLowerCase() === ctx.userId.toLowerCase()) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'userId', issue: 'self' }]);
    }
    const issued = await this.db.run(toDbContext(ctx), async (tx) => {
      const m = await this.members.member(tx, tenantId, userId);
      if (!m || m.status !== 'ACTIVE') throw new DomainError('NOT_FOUND');
      return this.recovery.issue(tx, { tenantId, userId: m.userId, issuedBy: ctx.userId });
    });
    const now = this.clock.now();
    return {
      code: issued.code,
      expiresAt: issued.expiresAt.toISOString(),
      expiresInSec: Math.round((issued.expiresAt.getTime() - now.getTime()) / 1000),
    };
  }

  private async setStatus(
    ctx: RequestContext,
    userId: string,
    status: 'ACTIVE' | 'DEACTIVATED',
  ): Promise<TeamMemberResponse> {
    const tenantId = this.tenant(ctx);
    if (userId.toLowerCase() === ctx.userId.toLowerCase()) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'userId', issue: 'self' }]);
    }
    return this.db.run(toDbContext(ctx), async (tx) => {
      const m = await this.members.member(tx, tenantId, userId);
      if (!m) throw new DomainError('NOT_FOUND');
      if (m.role === 'OWNER')
        throw new DomainError('VALIDATION_FAILED', [{ field: 'userId', issue: 'isOwner' }]);
      if (m.status !== status) await this.members.setStatus(tx, m.membershipId, status);
      return memberView({ ...m, status });
    });
  }

  private async requireMember(ctx: RequestContext, userId: string): Promise<MemberRow> {
    const tenantId = this.tenant(ctx);
    const m = await this.db.run(toDbContext(ctx), (tx) => this.members.member(tx, tenantId, userId));
    if (!m) throw new DomainError('NOT_FOUND');
    return m;
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
