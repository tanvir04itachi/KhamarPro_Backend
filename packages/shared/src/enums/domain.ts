/**
 * Domain enumerations (DomainModelAndBusinessRules §2), shared by backend, web and Android.
 * Each is a frozen object of UPPER_SNAKE_CASE string values plus a union type of the same name.
 * Enum changes are API changes: add values only, never rename or remove in v1.
 */
function values<const T extends readonly string[]>(...items: T): { readonly [K in T[number]]: K } {
  const out: Record<string, string> = {};
  for (const item of items) out[item] = item;
  return Object.freeze(out) as { readonly [K in T[number]]: K };
}

export type EnumValue<E> = E[keyof E];

export const TenantType = values('FARM', 'DEALER', 'PROGRAMME', 'CONTRACT_COMPANY', 'PLATFORM');
export type TenantType = EnumValue<typeof TenantType>;

export const Role = values(
  'OWNER',
  'MANAGER',
  'WORKER',
  'VET',
  'ACCOUNTANT',
  'CONTRACT_OFFICER',
  'SUPPLIER',
  'CO_OWNER',
  'DEALER_ADMIN',
  'DEALER_STAFF',
  'FIELD_AGENT',
  'PROGRAMME_MANAGER',
  'SUPPORT_AGENT',
  'SUPER_ADMIN',
  'EXPERT_REVIEWER',
);
export type Role = EnumValue<typeof Role>;

export const FarmType = values('POULTRY', 'FISH', 'MIXED');
export type FarmType = EnumValue<typeof FarmType>;

export const UnitType = values('SHED', 'POND', 'GHER');
export type UnitType = EnumValue<typeof UnitType>;

export const UnitStatus = values('EMPTY', 'PREPARING', 'ACTIVE', 'CLEANING', 'RESTING', 'MAINTENANCE');
export type UnitStatus = EnumValue<typeof UnitStatus>;

export const AreaUnit = values('DECIMAL', 'BIGHA', 'SQFT', 'SQM', 'HECTARE');
export type AreaUnit = EnumValue<typeof AreaUnit>;

export const SpeciesCategory = values('BROILER', 'SONALI', 'LAYER', 'DUCK', 'QUAIL', 'FISH', 'SHRIMP');
export type SpeciesCategory = EnumValue<typeof SpeciesCategory>;

/** The groups that symptoms, alert defaults and catalog filters use. */
export const SpeciesGroup = values('POULTRY', 'FISH');
export type SpeciesGroup = EnumValue<typeof SpeciesGroup>;

/** POULTRY or FISH for a species category; shrimp is aquaculture, so it goes with fish. */
export function speciesGroupOf(category: SpeciesCategory): SpeciesGroup {
  return category === 'FISH' || category === 'SHRIMP' ? 'FISH' : 'POULTRY';
}

/** Review state of a batch template version (FR-AUD-04). Only APPROVED is expert-reviewed. */
export const TemplateStatus = values('DRAFT', 'SUBMITTED', 'APPROVED', 'RETIRED');
export type TemplateStatus = EnumValue<typeof TemplateStatus>;

/** Kinds of task in a batch template schedule. */
export const ScheduleItemType = values('VACCINATION', 'TREATMENT', 'SAMPLING', 'CHECK');
export type ScheduleItemType = EnumValue<typeof ScheduleItemType>;

export const BatchStatus = values('ACTIVE', 'CLOSED', 'CANCELLED');
export type BatchStatus = EnumValue<typeof BatchStatus>;

export const CultureMode = values('SINGLE_CYCLE', 'ROLLING');
export type CultureMode = EnumValue<typeof CultureMode>;

export const FundingType = values('CASH', 'DEALER_CREDIT', 'CONTRACT');
export type FundingType = EnumValue<typeof FundingType>;

export const BatchStage = values(
  'BROODING',
  'GROWING',
  'FINISHING',
  'PRE_LAY',
  'LAYING',
  'POST_PEAK',
  'CULLING',
  'NURSING',
  'GROW_OUT',
  'HARVEST',
);
export type BatchStage = EnumValue<typeof BatchStage>;

export const EntrySource = values('OWNER_APP', 'WORKER_APP', 'WEB', 'AGENT', 'DEALER', 'SMS', 'IMPORT');
export type EntrySource = EnumValue<typeof EntrySource>;

export const QtyUnit = values(
  'KG',
  'G',
  'BAG',
  'SCOOP',
  'LITRE',
  'ML',
  'PIECE',
  'DOZEN',
  'HALI',
  'TRAY',
  'MAUND',
  'SEER',
  'VIAL',
  'DOSE',
);
export type QtyUnit = EnumValue<typeof QtyUnit>;

export const ItemCategory = values(
  'FEED',
  'MEDICINE',
  'VACCINE',
  'DISINFECTANT',
  'LIME',
  'FERTILIZER',
  'LITTER',
  'FUEL',
  'PROBIOTIC',
  'MINERAL',
  'OTHER',
);
export type ItemCategory = EnumValue<typeof ItemCategory>;

export const MovementType = values(
  'PURCHASE',
  'CONSUME',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'ADJUST',
  'MIX_PRODUCE',
  'MIX_CONSUME',
  'OPENING',
);
export type MovementType = EnumValue<typeof MovementType>;

export const CostingMethod = values('WAVG', 'FIFO');
export type CostingMethod = EnumValue<typeof CostingMethod>;

export const HealthEventType = values(
  'VACCINATION',
  'TREATMENT',
  'DISEASE',
  'POST_MORTEM',
  'LAB',
  'PREVENTIVE',
);
export type HealthEventType = EnumValue<typeof HealthEventType>;

/** How a vaccine or medicine is given. */
export const HealthRoute = values(
  'DRINKING_WATER',
  'FEED',
  'EYE_DROP',
  'NOSE_DROP',
  'SPRAY',
  'INJECTION',
  'WING_WEB',
  'POND_WATER',
  'OTHER',
);
export type HealthRoute = EnumValue<typeof HealthRoute>;

/** How bad the symptoms look to the farmer (M-58). */
export const SymptomSeverity = values('MILD', 'MODERATE', 'SEVERE');
export type SymptomSeverity = EnumValue<typeof SymptomSeverity>;

/** The upazila office that is told about a notifiable disease. */
export const OfficeKind = values('LIVESTOCK', 'FISHERIES');
export type OfficeKind = EnumValue<typeof OfficeKind>;

/** A task that was moved stays PENDING; whether it is overdue follows from its date. */
export const TaskStatus = values('PENDING', 'DONE', 'SKIPPED');
export type TaskStatus = EnumValue<typeof TaskStatus>;

export const ProductType = values(
  'LIVE_BIRD',
  'LIVE_FISH',
  'EGG',
  'SPENT_HEN',
  'LITTER',
  'FEED_BAG',
  'OTHER',
);
export type ProductType = EnumValue<typeof ProductType>;

export const PricingUnit = values('PER_KG', 'PER_PIECE', 'PER_DOZEN', 'PER_HUNDRED', 'PER_MAUND');
export type PricingUnit = EnumValue<typeof PricingUnit>;

export const SaleChannel = values('DIRECT', 'DEALER_BUYBACK', 'ARATDAR', 'CONTRACT');
export type SaleChannel = EnumValue<typeof SaleChannel>;

export const DeductionType = values('SHRINKAGE', 'COMMISSION', 'TOLL', 'TRANSPORT', 'OTHER');
export type DeductionType = EnumValue<typeof DeductionType>;

export const BuyerType = values('PAIKAR', 'ARATDAR', 'DEALER', 'COMPANY', 'RETAIL', 'OTHER');
export type BuyerType = EnumValue<typeof BuyerType>;

export const PaymentMethod = values('CASH', 'BKASH', 'NAGAD', 'BANK', 'CARD', 'DEALER_OFFSET');
export type PaymentMethod = EnumValue<typeof PaymentMethod>;

/** Whom the farm gets money from or gives money to. */
export const PaymentParty = values('BUYER', 'SUPPLIER', 'DEALER', 'WORKER');
export type PaymentParty = EnumValue<typeof PaymentParty>;

export const PaymentDirection = values('IN', 'OUT');
export type PaymentDirection = EnumValue<typeof PaymentDirection>;

/** What a part of a payment settles; OPENING is what was owed before the first record. */
export const AllocationTarget = values('OPENING', 'SALE', 'PURCHASE', 'EXPENSE', 'DEALER_ENTRY');
export type AllocationTarget = EnumValue<typeof AllocationTarget>;

export const ExpenseCategory = values(
  'DOC',
  'FINGERLING',
  'FEED',
  'MEDICINE',
  'VACCINE',
  'LABOUR',
  'ELECTRICITY',
  'FUEL',
  'WATER',
  'LIME_FERTILIZER',
  'LITTER',
  'LEASE',
  'REPAIR',
  'TRANSPORT',
  'INSURANCE',
  'INTEREST',
  'OTHER',
);
export type ExpenseCategory = EnumValue<typeof ExpenseCategory>;

export const AllocationRule = values('DIRECT', 'DAYS', 'AREA', 'POP_DAYS');
export type AllocationRule = EnumValue<typeof AllocationRule>;

export const DealerLedgerType = values(
  'CREDIT_SUPPLY',
  'PAYMENT',
  'BUYBACK',
  'DISCOUNT',
  'ADJUSTMENT',
  'REVERSAL',
);
export type DealerLedgerType = EnumValue<typeof DealerLedgerType>;

export const DisputeStatus = values('NONE', 'OPEN', 'RESOLVED');
export type DisputeStatus = EnumValue<typeof DisputeStatus>;

/** KEPT: the line was right. CORRECTED: the dealer reversed it or made up for it. */
export const DisputeResolution = values('CORRECTED', 'KEPT');
export type DisputeResolution = EnumValue<typeof DisputeResolution>;

/** ACTIVE while the farm shares; the account stays when it is REVOKED (AC-17). */
export const DealerLinkStatus = values('PENDING', 'ACTIVE', 'DECLINED', 'REVOKED');
export type DealerLinkStatus = EnumValue<typeof DealerLinkStatus>;

/** When goods taken on credit are to be paid: with the sale of the batch, or by a date. */
export const RepaymentTerm = values('AT_SALE', 'BY_DATE');
export type RepaymentTerm = EnumValue<typeof RepaymentTerm>;

/** What a dealer sells (D-01). */
export const DealerProduct = values('FEED', 'DOC', 'MEDICINE', 'FINGERLING');
export type DealerProduct = EnumValue<typeof DealerProduct>;

export const ConsentScope = values(
  'BATCH_STATUS',
  'MORTALITY',
  'ALERTS',
  'DAILY_RECORDS',
  'HEALTH',
  'PROFIT',
  'LEDGER_SELF',
  'RECORD_ON_BEHALF',
  'SUPPORT_SCREENS',
);
export type ConsentScope = EnumValue<typeof ConsentScope>;

export const AlertSeverity = values('INFO', 'WARNING', 'CRITICAL');
export type AlertSeverity = EnumValue<typeof AlertSeverity>;

export const AlertStatus = values('OPEN', 'ACKNOWLEDGED', 'SNOOZED', 'RESOLVED');
export type AlertStatus = EnumValue<typeof AlertStatus>;

/** How a person is told. IN_APP is the list in the app itself. */
export const NotificationChannel = values('PUSH', 'SMS', 'IN_APP');
export type NotificationChannel = EnumValue<typeof NotificationChannel>;

/** SKIPPED: not sent on purpose, such as when the alert was over by then. */
export const NotificationStatus = values('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED');
export type NotificationStatus = EnumValue<typeof NotificationStatus>;

export const HeatBand = values('NORMAL', 'ALERT', 'DANGER', 'EMERGENCY');
export type HeatBand = EnumValue<typeof HeatBand>;

export const LossType = values('HEATWAVE', 'FLOOD', 'CYCLONE', 'DISEASE', 'THEFT', 'POWER_FAILURE', 'OTHER');
export type LossType = EnumValue<typeof LossType>;

export const SubscriptionState = values('TRIAL', 'ACTIVE', 'GRACE', 'READ_ONLY', 'CANCELLED');
export type SubscriptionState = EnumValue<typeof SubscriptionState>;

export const PlanType = values('FREE', 'PER_BATCH', 'MONTHLY', 'ANNUAL', 'SPONSORED');
export type PlanType = EnumValue<typeof PlanType>;

/** What an uploaded file shows (APIEndpoint §27). */
export const MediaPurpose = values(
  'MORTALITY',
  'SYMPTOM',
  'RECEIPT',
  'CONSENT',
  'LOSS',
  'PREPARATION',
  'AVATAR',
);
export type MediaPurpose = EnumValue<typeof MediaPurpose>;

export const MediaStatus = values('UPLOADING', 'READY', 'REJECTED');
export type MediaStatus = EnumValue<typeof MediaStatus>;

/** Alert types (DomainModel §6). */
export const AlertType = values(
  'MORTALITY_SPIKE',
  'FEED_DEVIATION',
  'FCR_DRIFT',
  'WEIGHT_LAG',
  'EGG_DROP',
  'WATER_OUT_OF_RANGE',
  'MISSING_ENTRY',
  'VACCINATION_DUE',
  'VACCINATION_OVERDUE',
  'LOW_STOCK',
  'EXPIRY',
  'WITHDRAWAL_CONFLICT',
  'HEAT_STRESS',
  'POWER_OUTAGE',
  'EXTREME_WEATHER',
  'PRICE_MOVE',
  'DEALER_CREDIT_DUE',
  'LEASE_RENEWAL',
  'REGISTRATION_RENEWAL',
  'SAMPLING_DUE',
  'NOTIFIABLE_DISEASE',
);
export type AlertType = EnumValue<typeof AlertType>;

/** Profit modes (DomainModel §5.9). */
export const ProfitMode = values('DIRECT', 'FULL');
export type ProfitMode = EnumValue<typeof ProfitMode>;

/**
 * True when `value` is one of the enum's values. Clients must tolerate unknown values from a newer
 * server and show "অন্যান্য / Other" (DomainModel §2) instead of failing.
 */
export function isEnumValue<E extends Readonly<Record<string, string>>>(
  enumObject: E,
  value: unknown,
): value is EnumValue<E> {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(enumObject, value);
}

/** Decodes a value, falling back to `fallback` (e.g. 'OTHER') for unknown or missing values. */
export function decodeEnum<E extends Readonly<Record<string, string>>, F extends string>(
  enumObject: E,
  value: unknown,
  fallback: F,
): EnumValue<E> | F {
  return isEnumValue(enumObject, value) ? value : fallback;
}
