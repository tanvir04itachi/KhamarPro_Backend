import { type Role } from '../enums/domain';

/**
 * Capability names and the farm-tenant matrix (SRS §3.2, SecurityAndAccessControl §3.2). The backend
 * enforces them with @Capability(); web and Android use the same names to hide what a role cannot do
 * (hiding is never authorisation). `<resource>.view` is the "R" of the matrix; a role that may write a
 * resource may also read it. Conditions in the matrix cells (own entries the same day, a reason for
 * past days, no delete for managers) are enforced by the services, not by the capability alone.
 */
const names = [
  'farm.view',
  'farm.create',
  'farm.manage',
  'farm.delete',
  'batch.view',
  'batch.create',
  'batch.update',
  'batch.close',
  'batch.correct_placement',
  'batch.adjust_closed',
  'daily.view',
  'daily.create',
  'daily.update_today',
  'daily.update_past',
  'daily.approve_late',
  'stock.view',
  'stock.manage',
  'stock.consume',
  'stock.approve_adjustment',
  'purchase.cancel',
  'health.view',
  'health.administer',
  'health.prescribe',
  'disease.view',
  'disease.log',
  'water.view',
  'water.record',
  'sample.view',
  'sample.record',
  'sale.view',
  'sale.create',
  'sale.override_withdrawal',
  'sale.cancel',
  // Reading payments and ledgers needs finance.view.
  'payment.manage',
  'payment.cancel',
  'expense.view',
  'expense.manage',
  // An expense is not deleted: a wrong one is cancelled with a reason.
  'expense.delete',
  'allocation_rule.manage',
  'supplier.view',
  'supplier.manage',
  'supplier.delete',
  'finance.view',
  'finance.view_settlement',
  'user.view',
  'user.manage',
  'billing.view',
  'billing.manage',
  'audit.view',
  'consent.manage',
  // Which dealers and farms work together; the amounts need dealer_account.view.
  'dealer_link.view',
  'dealer_account.view',
  'dealer_ledger.dispute',
  // The side of the dealer.
  'dealer_profile.manage',
  'dealer_link.manage',
  'dealer_ledger.record',
  'dealer_ledger.reverse',
  'alert.view',
  // Acknowledge, snooze and tick the checklist.
  'alert.handle',
  'alert.resolve',
  'alert_threshold.view',
  'alert_threshold.manage',
  'sms_usage.view',
] as const;

export type Capability = (typeof names)[number];

/** Capability.X === 'X' for every name, e.g. Capability['finance.view']. */
export const Capability = Object.freeze(
  Object.fromEntries(names.map((n) => [n, n])) as { readonly [K in Capability]: K },
);

export const CAPABILITIES: readonly Capability[] = Object.freeze([...names]);

/** The money capability: response fields marked as finance are removed without it (AC-12). */
export const FINANCE_CAPABILITY: Capability = 'finance.view';

type Matrix = Readonly<Partial<Record<Role, readonly Capability[]>>>;

/** Only for members of a dealer tenant. */
const DEALER_ONLY: readonly Capability[] = [
  'dealer_profile.manage',
  'dealer_link.manage',
  'dealer_ledger.record',
  'dealer_ledger.reverse',
];

const READ_ONLY_FARM: readonly Capability[] = ['farm.view', 'batch.view', 'daily.view', 'alert.view'];

/** Rows of SRS §3.2 per role. MANAGER gets finance.view and payment.manage only with can_view_finance (see below). */
const FARM_MATRIX: Matrix = {
  OWNER: names.filter((n) => n !== 'finance.view_settlement' && !DEALER_ONLY.includes(n)),
  MANAGER: [
    'farm.view',
    'farm.manage',
    'batch.view',
    'batch.create',
    'batch.update',
    'batch.close',
    'daily.view',
    'daily.create',
    'daily.update_today',
    'daily.update_past',
    'daily.approve_late',
    'stock.view',
    'stock.manage',
    'stock.consume',
    'health.view',
    'health.administer',
    'health.prescribe',
    'disease.view',
    'disease.log',
    'water.view',
    'water.record',
    'sample.view',
    'sample.record',
    'sale.view',
    'sale.create',
    'expense.view',
    'expense.manage',
    'supplier.view',
    'supplier.manage',
    'user.view',
    'audit.view',
    'dealer_link.view',
    'alert.view',
    'alert.handle',
    'alert.resolve',
    'alert_threshold.view',
  ],
  // Workers see their assigned farms and batches to record against them; never money (AC-12).
  WORKER: [
    'farm.view',
    'batch.view',
    'daily.view',
    'daily.create',
    'daily.update_today',
    'stock.view',
    'stock.consume',
    'health.view',
    'health.administer',
    'disease.view',
    'disease.log',
    'water.view',
    'water.record',
    'sample.view',
    'sample.record',
    'alert.view',
    'alert.handle',
  ],
  // Only who works with the animals may silence an alert.
  VET: [
    ...READ_ONLY_FARM,
    'alert.handle',
    'stock.view',
    'health.view',
    'health.prescribe',
    'disease.view',
    'disease.log',
    'water.view',
    'sample.view',
  ],
  ACCOUNTANT: [
    ...READ_ONLY_FARM,
    'stock.view',
    'health.view',
    'sale.view',
    'sale.create',
    'sale.cancel',
    'payment.manage',
    'payment.cancel',
    'expense.view',
    'expense.manage',
    'expense.delete',
    'supplier.view',
    'supplier.manage',
    'supplier.delete',
    'finance.view',
    'billing.view',
    'audit.view',
    'dealer_link.view',
    'dealer_account.view',
  ],
  CONTRACT_OFFICER: [
    ...READ_ONLY_FARM,
    'stock.view',
    'health.view',
    'disease.view',
    'water.view',
    'sample.view',
    'sale.view',
    'expense.view',
    'supplier.view',
    'finance.view_settlement',
  ],
};

/** Roles in a dealer tenant (SecurityAndAccessControl §3.2). What they see of a farm is up to its consent. */
const DEALER_STAFF_CAPABILITIES: readonly Capability[] = [
  'dealer_link.view',
  'dealer_link.manage',
  'dealer_account.view',
  'dealer_ledger.record',
];
const DEALER_MATRIX: Matrix = {
  DEALER_ADMIN: [
    ...DEALER_STAFF_CAPABILITIES,
    'dealer_profile.manage',
    'dealer_ledger.reverse',
    'user.view',
    'user.manage',
  ],
  DEALER_STAFF: DEALER_STAFF_CAPABILITIES,
};

export interface CapabilityOptions {
  /** membership.can_view_finance: gives a MANAGER finance.view and payment.manage (SRS §3.2 "if allowed"). */
  readonly canViewFinance: boolean;
}

/**
 * The capabilities of a member role in its tenant. Roles of a programme, of support and of the platform get
 * theirs with their modules; until then they hold none.
 */
export function capabilitiesFor(role: Role, options: CapabilityOptions): ReadonlySet<Capability> {
  const caps = new Set<Capability>(FARM_MATRIX[role] ?? DEALER_MATRIX[role] ?? []);
  if (role === 'MANAGER' && options.canViewFinance) caps.add('finance.view').add('payment.manage');
  return caps;
}

export function isCapability(value: unknown): value is Capability {
  return typeof value === 'string' && (names as readonly string[]).includes(value);
}
