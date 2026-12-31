import { Injectable } from '@nestjs/common';

import { type TenantMember } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { type DisplayPrefs, displayPrefs } from '../domain/display-prefs';
import { AccessRepository, type MemberRow } from '../repositories/access.repository';
import { grantFarmAccess, toFarmAccess } from './access.service';

/** Somebody who may work in a tenant, and how to reach them. */
export interface DirectoryEntry extends DisplayPrefs {
  readonly userId: string;
  readonly mobile: string;
  readonly language: 'bn' | 'en';
  readonly member: TenantMember;
}

/** Everybody with access to a tenant, for work that no request of theirs starts. */
@Injectable()
export class MemberDirectoryService {
  constructor(private readonly access: AccessRepository) {}

  /**
   * Active members, then consultants with a live grant. Runs in the tenant's transaction. `userId` limits it
   * to one person. The same rules as for a request (AccessService.membership): nobody is told more than
   * they could open.
   */
  async of(tx: TxClient, tenantId: string, now: Date, userId?: string): Promise<DirectoryEntry[]> {
    const tenant = await this.access.openTenant(tx, tenantId);
    if (!tenant) return [];
    const base = { tenantId, tenantType: tenant.type };
    const members = (await this.access.members(tx, tenantId, userId)).map((m) =>
      entry(m.user, {
        ...base,
        role: m.role,
        canViewFinance: m.canViewFinance,
        farmAccess: toFarmAccess(m.role, m.farmAccess),
      }),
    );
    const known = new Set(members.map((m) => m.userId));
    for (const g of await this.access.grantees(tx, tenantId, now, userId)) {
      if (known.has(g.grantee.id)) continue;
      known.add(g.grantee.id);
      const farmAccess = grantFarmAccess(g.farmIds);
      members.push(entry(g.grantee, { ...base, role: g.role, canViewFinance: false, farmAccess }));
    }
    return members;
  }
}

const entry = (user: MemberRow['user'], member: TenantMember): DirectoryEntry => ({
  userId: user.id,
  mobile: user.mobile,
  language: user.language === 'en' ? 'en' : 'bn',
  ...displayPrefs(user.prefs),
  member,
});
