import {
  AlertSeverity as DbAlertSeverity,
  AlertType as DbAlertType,
  AreaUnit as DbAreaUnit,
  BatchStatus as DbBatchStatus,
  CultureMode as DbCultureMode,
  EntrySource as DbEntrySource,
  FarmType as DbFarmType,
  FundingType as DbFundingType,
  ItemCategory as DbItemCategory,
  MediaPurpose as DbMediaPurpose,
  MediaStatus as DbMediaStatus,
  Role as DbRole,
  SpeciesCategory as DbSpeciesCategory,
  SpeciesGroup as DbSpeciesGroup,
  TemplateStatus as DbTemplateStatus,
  TenantType as DbTenantType,
  UnitStatus as DbUnitStatus,
  UnitType as DbUnitType,
} from '@prisma/client';
import {
  AlertSeverity,
  AlertType,
  AreaUnit,
  BatchStatus,
  CultureMode,
  EntrySource,
  FarmType,
  FundingType,
  ItemCategory,
  MediaPurpose,
  MediaStatus,
  Role,
  SpeciesCategory,
  SpeciesGroup,
  TemplateStatus,
  TenantType,
  UnitStatus,
  UnitType,
} from '@khamarpro/shared';

import { AUTH_DB_ROLE } from './tenant-prisma.service';

/** The database enums must match the shared package exactly. */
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

  it.each([
    ['SpeciesCategory', DbSpeciesCategory, SpeciesCategory],
    ['SpeciesGroup', DbSpeciesGroup, SpeciesGroup],
    ['TemplateStatus', DbTemplateStatus, TemplateStatus],
    ['ItemCategory', DbItemCategory, ItemCategory],
    ['AlertSeverity', DbAlertSeverity, AlertSeverity],
    ['AlertType', DbAlertType, AlertType],
    ['BatchStatus', DbBatchStatus, BatchStatus],
    ['CultureMode', DbCultureMode, CultureMode],
    ['FundingType', DbFundingType, FundingType],
    ['EntrySource', DbEntrySource, EntrySource],
    ['MediaPurpose', DbMediaPurpose, MediaPurpose],
    ['MediaStatus', DbMediaStatus, MediaStatus],
  ])('match the enum %s (B13–B17)', (_name, db, shared) => {
    expect(Object.values(db).sort()).toEqual(Object.values(shared).sort());
  });

  it('keep the auth service context out of the member roles', () => {
    expect(Object.values(Role)).not.toContain(AUTH_DB_ROLE);
  });
});
