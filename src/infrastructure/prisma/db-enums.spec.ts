import {
  AlertSeverity as DbAlertSeverity,
  AlertStatus as DbAlertStatus,
  AlertType as DbAlertType,
  AreaUnit as DbAreaUnit,
  BatchStatus as DbBatchStatus,
  CultureMode as DbCultureMode,
  EntrySource as DbEntrySource,
  FarmType as DbFarmType,
  FundingType as DbFundingType,
  HealthEventType as DbHealthEventType,
  HealthRoute as DbHealthRoute,
  NotificationChannel as DbNotificationChannel,
  NotificationStatus as DbNotificationStatus,
  OfficeKind as DbOfficeKind,
  SymptomSeverity as DbSymptomSeverity,
  ItemCategory as DbItemCategory,
  MediaPurpose as DbMediaPurpose,
  MediaStatus as DbMediaStatus,
  Role as DbRole,
  ScheduleItemType as DbScheduleItemType,
  SpeciesCategory as DbSpeciesCategory,
  SpeciesGroup as DbSpeciesGroup,
  TaskStatus as DbTaskStatus,
  TemplateStatus as DbTemplateStatus,
  TenantType as DbTenantType,
  UnitStatus as DbUnitStatus,
  UnitType as DbUnitType,
  AllocationRule as DbAllocationRule,
  AllocationTarget as DbAllocationTarget,
  ExpenseCategory as DbExpenseCategory,
  BuyerType as DbBuyerType,
  DeductionType as DbDeductionType,
  PaymentDirection as DbPaymentDirection,
  PaymentMethod as DbPaymentMethod,
  PaymentParty as DbPaymentParty,
  PricingUnit as DbPricingUnit,
  ProductType as DbProductType,
  SaleChannel as DbSaleChannel,
} from '@prisma/client';
import {
  AlertSeverity,
  AlertStatus,
  AlertType,
  AreaUnit,
  BatchStatus,
  CultureMode,
  EntrySource,
  FarmType,
  FundingType,
  HealthEventType,
  HealthRoute,
  OfficeKind,
  SymptomSeverity,
  ItemCategory,
  MediaPurpose,
  MediaStatus,
  NotificationChannel,
  NotificationStatus,
  Role,
  ScheduleItemType,
  SpeciesCategory,
  SpeciesGroup,
  TaskStatus,
  TemplateStatus,
  TenantType,
  UnitStatus,
  UnitType,
  AllocationRule,
  AllocationTarget,
  BuyerType,
  ExpenseCategory,
  DeductionType,
  PaymentDirection,
  PaymentMethod,
  PaymentParty,
  PricingUnit,
  ProductType,
  SaleChannel,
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
    ['AlertStatus', DbAlertStatus, AlertStatus],
    ['AlertType', DbAlertType, AlertType],
    ['BatchStatus', DbBatchStatus, BatchStatus],
    ['CultureMode', DbCultureMode, CultureMode],
    ['FundingType', DbFundingType, FundingType],
    ['EntrySource', DbEntrySource, EntrySource],
    ['MediaPurpose', DbMediaPurpose, MediaPurpose],
    ['MediaStatus', DbMediaStatus, MediaStatus],
    ['HealthEventType', DbHealthEventType, HealthEventType],
    ['HealthRoute', DbHealthRoute, HealthRoute],
    ['SymptomSeverity', DbSymptomSeverity, SymptomSeverity],
    ['NotificationChannel', DbNotificationChannel, NotificationChannel],
    ['NotificationStatus', DbNotificationStatus, NotificationStatus],
    ['OfficeKind', DbOfficeKind, OfficeKind],
    ['ScheduleItemType', DbScheduleItemType, ScheduleItemType],
    ['TaskStatus', DbTaskStatus, TaskStatus],
    ['AllocationTarget', DbAllocationTarget, AllocationTarget],
    ['AllocationRule', DbAllocationRule, AllocationRule],
    ['ExpenseCategory', DbExpenseCategory, ExpenseCategory],
    ['BuyerType', DbBuyerType, BuyerType],
    ['DeductionType', DbDeductionType, DeductionType],
    ['PaymentDirection', DbPaymentDirection, PaymentDirection],
    ['PaymentMethod', DbPaymentMethod, PaymentMethod],
    ['PaymentParty', DbPaymentParty, PaymentParty],
    ['PricingUnit', DbPricingUnit, PricingUnit],
    ['ProductType', DbProductType, ProductType],
    ['SaleChannel', DbSaleChannel, SaleChannel],
  ])('match the enum %s (B13–B29)', (_name, db, shared) => {
    expect(Object.values(db).sort()).toEqual(Object.values(shared).sort());
  });

  it('keep the auth service context out of the member roles', () => {
    expect(Object.values(Role)).not.toContain(AUTH_DB_ROLE);
  });
});
