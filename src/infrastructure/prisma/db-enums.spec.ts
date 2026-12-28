import {
  AreaUnit as DbAreaUnit,
  FarmType as DbFarmType,
  Role as DbRole,
  TenantType as DbTenantType,
  UnitStatus as DbUnitStatus,
  UnitType as DbUnitType,
} from '@prisma/client';
import { AreaUnit, FarmType, Role, TenantType, UnitStatus, UnitType } from '@khamarpro/shared';

import { AUTH_DB_ROLE } from './tenant-prisma.service';

/** The database enums (migrations 20261221000000_tenancy and 20261228000000_farms) must match the shared package exactly. */
describe('database enums', () => {
  it('match @khamarpro/shared Role and TenantType', () => {
    expect(Object.values(DbRole).sort()).toEqual(Object.values(Role).sort());
    expect(Object.values(DbTenantType).sort()).toEqual(Object.values(TenantType).sort());
  });

  it('match the farm and unit enums (B12)', () => {
    expect(Object.values(DbFarmType).sort()).toEqual(Object.values(FarmType).sort());
    expect(Object.values(DbUnitType).sort()).toEqual(Object.values(UnitType).sort());
    expect(Object.values(DbUnitStatus).sort()).toEqual(Object.values(UnitStatus).sort());
    expect(Object.values(DbAreaUnit).sort()).toEqual(Object.values(AreaUnit).sort());
  });

  it('keep the auth service context out of the member roles', () => {
    expect(Object.values(Role)).not.toContain(AUTH_DB_ROLE);
  });
});
