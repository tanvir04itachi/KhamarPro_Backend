import { Role as DbRole, TenantType as DbTenantType } from '@prisma/client';
import { Role, TenantType } from '@khamarpro/shared';

import { AUTH_DB_ROLE } from './tenant-prisma.service';

/** The database enums (migration 20261221000000_tenancy) must match the shared package exactly. */
describe('database enums', () => {
  it('match @khamarpro/shared Role and TenantType', () => {
    expect(Object.values(DbRole).sort()).toEqual(Object.values(Role).sort());
    expect(Object.values(DbTenantType).sort()).toEqual(Object.values(TenantType).sort());
  });

  it('keep the auth service context out of the member roles', () => {
    expect(Object.values(Role)).not.toContain(AUTH_DB_ROLE);
  });
});
