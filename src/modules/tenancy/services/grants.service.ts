import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { AccountsService } from '../../identity';
import { GRANT_MAX_DAYS, grantExpiryIssue, grantStatus } from '../domain/grant.rules';
import { type CreateGrantDto, type GrantResponse } from '../dto/grant.dto';
import { GrantsRepository, type GrantRow } from '../repositories/grants.repository';
import { MembersRepository } from '../repositories/members.repository';
import { assertFarmsExist } from './assert-farms-exist';

function grantView(g: GrantRow, now: Date): GrantResponse {
  return {
    id: g.id,
    granteeUserId: g.granteeUserId,
    name: g.granteeName,
    mobile: g.granteeMobile,
    role: g.role,
    farmIds: g.farmIds,
    expiresAt: g.expiresAt.toISOString(),
    revokedAt: g.revokedAt?.toISOString() ?? null,
    status: grantStatus(g, now),
    createdAt: g.createdAt.toISOString(),
  };
}

/**
 * Consultant access grants (FR-USR-06, wireframe W-13, SecurityAndAccessControl §4.1): an owner lets a
 * vet who is not a member see chosen farms until a date, and can revoke it. The grantee picks the
 * tenant with X-Tenant-Id as a member would; the check runs on every request, so a revoke or an expiry
 * takes effect at once.
 */
@Injectable()
export class GrantsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly grants: GrantsRepository,
    private readonly members: MembersRepository,
    private readonly accounts: AccountsService,
    private readonly directory: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext): Promise<GrantResponse[]> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.grants.list(tx, tenantId));
    return rows.map((g) => grantView(g, now));
  }

  async create(ctx: RequestContext, dto: CreateGrantDto): Promise<GrantResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const expiresAt = new Date(dto.expiresAt);
    const farmIds = [...new Set(dto.farmIds.map((id) => id.toLowerCase()))];
    const issue = grantExpiryIssue(expiresAt, now);
    if (issue)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'expiresAt', issue, maxDays: GRANT_MAX_DAYS }]);

    // The consultant signs in with their own account; a grant never creates one.
    const granteeUserId = await this.accounts.findUserIdByMobile(dto.mobile);
    if (!granteeUserId) throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'noAccount' }]);

    const row = await this.db.run(toDbContext(ctx), async (tx) => {
      await this.grants.lockGrantee(tx, tenantId, granteeUserId);
      if (await this.members.member(tx, tenantId, granteeUserId)) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'alreadyMember' }]);
      }
      if (await this.grants.hasLiveGrant(tx, tenantId, granteeUserId, now)) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'mobile', issue: 'alreadyGranted' }]);
      }
      await assertFarmsExist(this.directory, tx, tenantId, farmIds);
      return this.grants.create(tx, {
        id: uuid7(now.getTime()),
        tenantId,
        granteeUserId,
        role: dto.role,
        farmIds,
        expiresAt,
        createdBy: ctx.userId,
        createdAt: now,
      });
    });
    return grantView(row, now);
  }

  /** Ends the grant now; a grant revoked or expired earlier stays as it is (idempotent). */
  async revoke(ctx: RequestContext, grantId: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    await this.db.run(toDbContext(ctx), async (tx) => {
      const g = await this.grants.find(tx, tenantId, grantId);
      if (!g) throw new DomainError('NOT_FOUND');
      await this.grants.revoke(tx, g.id, now);
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
