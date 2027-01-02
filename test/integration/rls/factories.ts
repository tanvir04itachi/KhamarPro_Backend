import { randomBytes } from 'node:crypto';

import { uuid7 } from '../../../src/shared';

/**
 * Minimal valid rows for the RLS test generator (TestingStrategy §6). Every table with a tenant_id
 * column needs an entry here; a table without one fails `generated.int-spec.ts`, which forces its
 * author to add it.
 *
 * Each factory returns the column values for one row owned by `tenantId` (the generator adds
 * tenant_id). Columns with database defaults can be left out; ids have none and must be given. Rows a
 * table depends on are created first: tenant-owned ones through `ctx.insert` (same tenant context),
 * platform rows such as app_user through `ctx.insertPlatform` (superuser connection, outside RLS). The
 * tenant rows themselves already exist.
 */
export interface RlsFactoryContext {
  readonly tenantId: string;
  /** Inserts a row into another tenant-owned table with the same tenant context; returns its id. */
  insert(table: string, values: Readonly<Record<string, unknown>>): Promise<string>;
  /** Inserts a platform row (no tenant_id) as the superuser; returns its id. */
  insertPlatform(table: string, values: Readonly<Record<string, unknown>>): Promise<string>;
}

export type RlsRowFactory = (ctx: RlsFactoryContext) => Promise<Readonly<Record<string, unknown>>>;

let mobileSeq = 0;
/** A unique valid Bangladeshi mobile number in E.164. */
export function testMobile(): string {
  mobileSeq += 1;
  return `+880171${String(mobileSeq).padStart(7, '0')}`;
}

const newUser = (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insertPlatform('app_user', { id: uuid7(), mobile: testMobile() });

const newMembership = async (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insert('membership', {
    id: uuid7(),
    tenant_id: ctx.tenantId,
    user_id: await newUser(ctx),
    role: 'WORKER',
  });

const farmRow = (): Record<string, unknown> => ({
  id: uuid7(),
  name: 'Farm',
  type: 'POULTRY',
  district: 'Gazipur',
  upazila: 'Sreepur',
});

const newFarm = (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insert('farm', { tenant_id: ctx.tenantId, ...farmRow() });

const unitRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  farm_id: await newFarm(ctx),
  name: 'Shed 1',
  type: 'SHED',
  capacity: 1000,
  area_value: '1200',
  area_unit: 'SQFT',
  area_sqm: '111.484',
});

const newSpecies = (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insertPlatform('species', {
    id: uuid7(),
    code: `TEST_${randomBytes(6).toString('hex').toUpperCase()}`,
    category: 'BROILER',
    species_group: 'POULTRY',
    name_bn: 'ব্রয়লার',
    name_en: 'Broiler',
  });

const batchRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => {
  const unit = await unitRow(ctx);
  const unitId = await ctx.insert('unit', { tenant_id: ctx.tenantId, ...unit });
  return {
    id: uuid7(),
    farm_id: unit['farm_id'],
    unit_id: unitId,
    exclusive_unit_id: unitId,
    code: `BR-${randomBytes(4).toString('hex')}`,
    species_id: await newSpecies(ctx),
    start_date: '2026-12-01',
    initial_qty: 1000,
    unit_cost: '40.00',
  };
};

const newBatch = async (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insert('batch', { tenant_id: ctx.tenantId, ...(await batchRow(ctx)) });

const entryRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  batch_id: await newBatch(ctx),
  record_date: '2026-12-02',
  mortality: 2,
  source: 'WEB',
  device_id: uuid7(),
  entered_by: await newUser(ctx),
  is_late: true,
  late_reason: 'Test',
  late_approval_status: 'PENDING',
});

/** An entry in the database, with the keys its child rows repeat. */
const newEntry = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => {
  const row = await entryRow(ctx);
  await ctx.insert('daily_record_entry', { tenant_id: ctx.tenantId, ...row });
  return row;
};

const mediaRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  purpose: 'MORTALITY',
  mime: 'image/jpeg',
  size_bytes: 300_000,
  sha256: randomBytes(32).toString('hex'),
  uploaded_by: await newUser(ctx),
});

/** Table name → factory. */
const supplierRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  type: 'FEED',
  name: 'Dealer',
  created_by: await newUser(ctx),
});

const itemRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  name: 'Grower feed',
  category: 'FEED',
  base_unit: 'KG',
  pack_size_kg: '25',
  created_by: await newUser(ctx),
});

const newItem = async (ctx: RlsFactoryContext): Promise<string> =>
  ctx.insert('inventory_item', { tenant_id: ctx.tenantId, ...(await itemRow(ctx)) });

const buyerRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  type: 'PAIKAR',
  name: 'রহিম পাইকার',
  created_by: await newUser(ctx),
});
const saleRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => {
  const batch = await batchRow(ctx);
  return {
    id: uuid7(),
    farm_id: batch['farm_id'],
    batch_id: await ctx.insert('batch', { tenant_id: ctx.tenantId, ...batch }),
    buyer_id: await ctx.insert('buyer', { tenant_id: ctx.tenantId, ...(await buyerRow(ctx)) }),
    sale_date: '2026-12-28',
    product_type: 'LIVE_BIRD',
    is_final: false,
    qty_units: 480,
    settlement_weight_kg: '960',
    pricing_unit: 'PER_KG',
    unit_price: '135',
    gross_amount: '129600',
    deduction_total: '1700',
    net_amount: '127900',
    paid: '0',
    due: '127900',
    channel: 'DIRECT',
    withdrawal_unverified_confirmed: false,
    created_by: await newUser(ctx),
  };
};
const paymentRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  farm_id: await newFarm(ctx),
  party_type: 'BUYER',
  buyer_id: await ctx.insert('buyer', { tenant_id: ctx.tenantId, ...(await buyerRow(ctx)) }),
  direction: 'IN',
  amount: '50000',
  unallocated: '50000',
  method: 'CASH',
  paid_on: '2026-12-28',
  created_by: await newUser(ctx),
});
/** A shared cost of a farm. */
const expenseRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  farm_id: await newFarm(ctx),
  category: 'ELECTRICITY',
  amount: '4500',
  expense_date: '2026-12-28',
  allocation_rule: 'POP_DAYS',
  period_from: '2026-12-01',
  period_to: '2026-12-31',
  payment_method: 'CASH',
  created_by: await newUser(ctx),
});
const purchaseRow = async (ctx: RlsFactoryContext): Promise<Record<string, unknown>> => ({
  id: uuid7(),
  farm_id: await newFarm(ctx),
  supplier_id: await ctx.insert('supplier', { tenant_id: ctx.tenantId, ...(await supplierRow(ctx)) }),
  purchase_date: '2026-12-02',
  discount: '0',
  transport_cost: '500',
  total: '150500',
  paid: '500',
  due: '150000',
  due_date: '2026-12-30',
  payment_status: 'PARTIAL',
  payment_method: 'CASH',
  created_by: await newUser(ctx),
});

export const RLS_FACTORIES: Readonly<Record<string, RlsRowFactory>> = {
  job_outbox: () => {
    const now = new Date();
    return Promise.resolve({
      id: uuid7(),
      queue: 'kpi-refresh',
      job_id: 'kpi:test',
      payload: {},
      run_at: now,
      created_at: now,
    });
  },
  membership: async (ctx) => ({ id: uuid7(), user_id: await newUser(ctx), role: 'WORKER' }),
  farm_access: async (ctx) => ({
    id: uuid7(),
    membership_id: await newMembership(ctx),
    farm_id: await newFarm(ctx),
  }),
  farm: () => Promise.resolve(farmRow()),
  unit: unitRow,
  unit_status_log: async (ctx) => ({
    id: uuid7(),
    unit_id: await ctx.insert('unit', { tenant_id: ctx.tenantId, ...(await unitRow(ctx)) }),
    from_status: 'EMPTY',
    to_status: 'PREPARING',
    changed_at: new Date(),
  }),
  batch: batchRow,
  stocking_line: async (ctx) => ({
    id: uuid7(),
    batch_id: await newBatch(ctx),
    species_id: await newSpecies(ctx),
    count: 500,
    stocked_on: '2026-12-01',
    kind: 'INITIAL',
  }),
  batch_kpi: async (ctx) => ({
    batch_id: await newBatch(ctx),
    as_of: '2026-12-01',
    age_days: 0,
    population: 1000,
    cum_mortality: 0,
    cum_culls: 0,
    lost_units: 0,
    sold_units: 0,
    mortality_pct: '0',
    livability_pct: '100',
    cum_feed_kg: '0',
    cost_to_date: '40000',
  }),
  batch_closing_cost: async (ctx) => ({
    batch_id: await newBatch(ctx),
    feed_cost: '158400',
    health_cost: '8000',
    expense_cost: '17000',
    closed_at: new Date(),
  }),
  batch_adjustment: async (ctx) => ({
    id: uuid7(),
    batch_id: await newBatch(ctx),
    kind: 'POST_CLOSE',
    reason: 'Test',
    created_at: new Date(),
  }),
  daily_record_entry: entryRow,
  daily_record: async (ctx) => ({
    batch_id: await newBatch(ctx),
    record_date: '2026-12-02',
    mortality: 2,
    culls: 0,
    feed_kg: '62.5',
    entry_count: 1,
    conflict_flag: false,
  }),
  mortality_detail: async (ctx) => {
    const entry = await newEntry(ctx);
    return {
      id: uuid7(),
      batch_id: entry['batch_id'],
      record_date: entry['record_date'],
      entry_id: entry['id'],
      cause_id: await ctx.insertPlatform('mortality_cause', {
        id: uuid7(),
        code: `TEST_${randomBytes(6).toString('hex').toUpperCase()}`,
        name_bn: 'পরীক্ষা',
        name_en: 'Test',
      }),
      count: 1,
      created_by: entry['entered_by'],
      created_at: new Date(),
    };
  },
  daily_record_revision: async (ctx) => {
    const entry = await newEntry(ctx);
    return {
      id: uuid7(),
      entry_id: entry['id'],
      changes: { mortality: { from: 2, to: 1 } },
      changed_by: entry['entered_by'],
      changed_at: new Date(),
    };
  },
  late_entry_approval: async (ctx) => {
    const entry = await newEntry(ctx);
    return {
      id: uuid7(),
      entry_id: entry['id'],
      batch_id: entry['batch_id'],
      status: 'PENDING',
      requested_by: entry['entered_by'],
    };
  },
  power_outage: async (ctx) => ({
    id: uuid7(),
    farm_id: await newFarm(ctx),
    start_at: '2026-12-02T05:30:00Z',
    end_at: '2026-12-02T08:30:00Z',
    generator_minutes: 120,
    fuel_litres: '4',
    fuel_cost: '440',
    created_by: await newUser(ctx),
  }),
  buyer: buyerRow,
  sale: saleRow,
  expense: expenseRow,
  expense_allocation: async (ctx) => ({
    id: uuid7(),
    expense_id: await ctx.insert('expense', { tenant_id: ctx.tenantId, ...(await expenseRow(ctx)) }),
    batch_id: await newBatch(ctx),
    amount: '1500',
    weight: '31000',
  }),
  allocation_rule: async (ctx) => ({ category: 'LEASE', rule: 'AREA', updated_by: await newUser(ctx) }),
  sale_deduction: async (ctx) => ({
    id: uuid7(),
    sale_id: await ctx.insert('sale', { tenant_id: ctx.tenantId, ...(await saleRow(ctx)) }),
    line_no: 1,
    type: 'COMMISSION',
    amount: '1200',
  }),
  payment: paymentRow,
  payment_allocation: async (ctx) => ({
    id: uuid7(),
    payment_id: await ctx.insert('payment', { tenant_id: ctx.tenantId, ...(await paymentRow(ctx)) }),
    target_type: 'OPENING',
    amount: '1000',
    created_at: new Date(),
  }),
  supplier: supplierRow,
  inventory_item: itemRow,
  purchase: purchaseRow,
  purchase_line: async (ctx) => ({
    id: uuid7(),
    purchase_id: await ctx.insert('purchase', { tenant_id: ctx.tenantId, ...(await purchaseRow(ctx)) }),
    line_no: 1,
    item_id: await newItem(ctx),
    qty: '50',
    qty_unit: 'BAG',
    qty_base: '1250',
    unit_price: '3000',
    line_total: '150000',
  }),
  stock_lot: async (ctx) => ({
    id: uuid7(),
    item_id: await newItem(ctx),
    farm_id: await newFarm(ctx),
    qty_in: '1250',
    qty_remaining: '1250',
    unit_cost: '120.4',
    received_on: '2026-12-02',
  }),
  stock_movement: async (ctx) => ({
    id: uuid7(),
    item_id: await newItem(ctx),
    farm_id: await newFarm(ctx),
    type: 'PURCHASE',
    qty: '1250',
    unit_cost: '120.4',
    value: '150500',
    ref_type: 'PURCHASE',
    ref_id: uuid7(),
    moved_on: '2026-12-02',
    created_by: await newUser(ctx),
  }),
  stock_adjustment: async (ctx) => ({
    id: uuid7(),
    item_id: await newItem(ctx),
    farm_id: await newFarm(ctx),
    qty: '-25',
    reason: 'SPOILAGE',
    note: 'x',
    status: 'PENDING',
    created_by: await newUser(ctx),
  }),
  stock_balance: async (ctx) => ({
    item_id: await newItem(ctx),
    farm_id: await newFarm(ctx),
    qty_on_hand: '1250',
    avg_cost: '120.4',
    value: '150500',
  }),
  sample: async (ctx) => ({
    id: uuid7(),
    batch_id: await newBatch(ctx),
    sample_date: '2026-12-08',
    sample_count: 2,
    total_weight_kg: '0.4',
    individual_weights_kg: ['0.19', '0.21'],
    avg_weight_kg: '0.2',
    cv_pct: '7.07',
    created_by: await newUser(ctx),
  }),
  schedule_task: async (ctx) => ({
    id: uuid7(),
    batch_id: await newBatch(ctx),
    item_key: 'GUMBORO',
    day: 10,
    kind: 'VACCINATION',
    name_bn: 'গামবোরো টিকা',
    name_en: 'Gumboro vaccination',
    planned_date: '2026-12-11',
    due_date: '2026-12-11',
    due_until: '2026-12-15',
  }),
  health_event: async (ctx) => {
    const userId = await newUser(ctx);
    return {
      id: uuid7(),
      batch_id: await newBatch(ctx),
      type: 'VACCINATION',
      event_date: '2026-12-11',
      item_id: await newItem(ctx),
      product_name: 'Gumboro vaccine',
      qty: '2',
      qty_unit: 'VIAL',
      administered_by: userId,
      created_by: userId,
    };
  },
  alert: async (ctx) => {
    const batchId = await newBatch(ctx);
    return {
      id: uuid7(),
      farm_id: await newFarm(ctx),
      batch_id: batchId,
      type: 'MORTALITY_SPIKE',
      severity: 'CRITICAL',
      dedupe_key: `MORTALITY_SPIKE:${batchId}`,
      occasion: '2026-12-11',
      params: { pct: '1.26' },
      threshold: { level: 'PLATFORM', params: { dailyPctAbove: '0.5' } },
      first_seen_at: '2026-12-11T10:00:00Z',
    };
  },
  notification: async (ctx) => ({
    id: uuid7(),
    user_id: await newUser(ctx),
    alert_id: await ctx.insert('alert', {
      tenant_id: ctx.tenantId,
      ...(await RLS_FACTORIES['alert']?.(ctx)),
    }),
    reason: 'RAISED',
    channel: 'PUSH',
    params: { farm: 'Farm', unit: null, batch: null, figures: {} },
  }),
  notification_pref: async (ctx) => ({ id: uuid7(), user_id: await newUser(ctx), sms: false }),
  sms_usage: () => Promise.resolve({ id: uuid7(), month: '2026-12', segments_sent: 3 }),
  alert_threshold_override: async (ctx) => ({
    id: uuid7(),
    scope: 'FARM',
    scope_id: await newFarm(ctx),
    type: 'LOW_STOCK',
    params: { feedDaysBelow: '5' },
    updated_by: await newUser(ctx),
  }),
  media: mediaRow,
  media_upload: async (ctx) => ({
    id: uuid7(),
    media_id: await ctx.insert('media', { tenant_id: ctx.tenantId, ...(await mediaRow(ctx)) }),
    chunk_size: 262_144,
    total_chunks: 2,
    received: [0],
    expires_at: new Date(Date.now() + 86_400_000),
  }),
  sync_op_log: () =>
    Promise.resolve({
      op_id: uuid7(),
      device_id: uuid7(),
      entity: 'farm',
      record_id: uuid7(),
      status: 'APPLIED',
      result: { serverVersion: 1, changed: true },
      created_at: new Date(),
    }),
  conflict_log: () =>
    Promise.resolve({
      id: uuid7(),
      entity: 'farm',
      record_id: uuid7(),
      field: 'name',
      device_id: uuid7(),
      created_at: new Date(),
    }),
  invitation: () =>
    Promise.resolve({
      id: uuid7(),
      mobile: testMobile(),
      role: 'WORKER',
      token_hash: randomBytes(16).toString('hex'),
      expires_at: new Date(Date.now() + 86_400_000),
    }),
  access_grant: async (ctx) => ({
    id: uuid7(),
    grantee_user_id: await newUser(ctx),
    role: 'VET',
    farm_ids: [uuid7()],
    expires_at: new Date(Date.now() + 86_400_000),
  }),
  consent: async (ctx) => ({
    id: uuid7(),
    grantee_tenant_id: await ctx.insertPlatform('tenant', { id: uuid7(), type: 'DEALER', name: 'Dealer' }),
    grantee_type: 'DEALER',
    scopes: ['BATCH_STATUS'],
    all_farms: true,
    consent_method: 'ON_SCREEN',
    granted_by: await newUser(ctx),
    granted_at: new Date(),
  }),
  dealer_profile: () => Promise.resolve({ products: ['FEED'], brands: [] }),
  recovery_code: async (ctx) => ({
    id: uuid7(),
    user_id: await newUser(ctx),
    issued_by: await newUser(ctx),
    code_hash: randomBytes(32).toString('hex'),
    expires_at: new Date(Date.now() + 600_000),
  }),
};

/**
 * Platform tables that carry a tenant_id but are deliberately not tenant-isolated, with the reason.
 * Keep this list short; every entry needs a review.
 */
export const RLS_EXEMPT_TABLES: Readonly<Record<string, string>> = {
  consent_request: 'written by the partner, not by the farm it names; isolated, see consents.int-spec.ts',
};
