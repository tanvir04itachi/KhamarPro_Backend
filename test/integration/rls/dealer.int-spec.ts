import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  SYSTEM_DB,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { testMobile } from './factories';
import { insertRow } from './sql';

/** The shared account of a dealer and a farm in the database (B33; BR-11, INV-07, AC-16), as khamar_app. */
const FARMER = uuid7();
const DEALER = uuid7();
const OTHER_FARMER = uuid7();
const OTHER_DEALER = uuid7();
const TABLES = ['dealer_link', 'dealer_ledger_entry', 'dealer_ledger_line', 'ledger_dispute'];

type Row = Record<string, unknown>;

describe('dealer accounts (RLS)', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let user: string;
  let linkId: string;
  let supply: string;

  const context = (tenantId: string): DbContext => ({ tenantId, userId: user, role: null });
  const run = (at: string | DbContext, sql: string, ...values: unknown[]): Promise<Row[]> =>
    tenantDb.run(typeof at === 'string' ? context(at) : at, (tx) =>
      tx.$queryRawUnsafe<Row[]>(sql, ...values),
    );
  const insert = (tenantId: string, table: string, row: Row): Promise<string> =>
    tenantDb.run(context(tenantId), (tx) => insertRow(tx, table, row));
  const count = async (at: string | DbContext, table: string): Promise<unknown> =>
    (await run(at, `SELECT count(*)::int AS n FROM "${table}"`))[0]?.['n'];

  const link = (over: Row = {}): Row => ({
    id: uuid7(),
    dealer_tenant_id: DEALER,
    farmer_tenant_id: FARMER,
    invited_mobile: testMobile(),
    farmer_name: 'সালমা',
    requested_scopes: ['BATCH_STATUS'],
    invited_by: user,
    sms_sent_at: new Date(),
    ...over,
  });
  const entry = (over: Row = {}): Row => ({
    id: uuid7(),
    link_id: linkId,
    dealer_tenant_id: DEALER,
    farmer_tenant_id: FARMER,
    type: 'CREDIT_SUPPLY',
    entry_date: '2026-12-02',
    amount: '1000.00',
    created_by: user,
    created_by_tenant_id: DEALER,
    created_at: new Date(),
    ...over,
  });
  const line = (entryId: string, over: Row = {}): Row => ({
    id: uuid7(),
    entry_id: entryId,
    line_no: 1,
    item_name: 'ফিড',
    qty: '1',
    unit: 'BAG',
    credit_price: '1000.00',
    line_total: '1000.00',
    ...over,
  });
  const dispute = (entryId: string, over: Row = {}): Row => ({
    id: uuid7(),
    entry_id: entryId,
    raised_by_tenant_id: FARMER,
    raised_by: user,
    note: 'ভুল',
    raised_at: new Date(),
    ...over,
  });
  const effectOf = async (id: string): Promise<unknown> =>
    (
      await run(FARMER, `SELECT balance_effect::text AS e FROM dealer_ledger_entry WHERE id = $1::uuid`, id)
    )[0]?.['e'];

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    for (const [id, type] of [
      [FARMER, 'FARM'],
      [OTHER_FARMER, 'FARM'],
      [DEALER, 'DEALER'],
      [OTHER_DEALER, 'DEALER'],
    ] as const) {
      await insertRow(admin, 'tenant', { id, type, name: type });
    }
    user = await insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });
    linkId = await insert(DEALER, 'dealer_link', link());
    await expect(insert(DEALER, 'dealer_ledger_entry', entry())).rejects.toThrow(/row-level security/);
    await run(
      FARMER,
      `UPDATE dealer_link SET status = 'ACTIVE', linked_at = now() WHERE id = $1::uuid`,
      linkId,
    );
    supply = await insert(DEALER, 'dealer_ledger_entry', entry());
    await insert(DEALER, 'dealer_ledger_line', line(supply));
    await insert(FARMER, 'ledger_dispute', dispute(supply));
  }, 120_000);

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('is read by the two sides and by nobody else', async () => {
    for (const table of TABLES) {
      expect([table, await count(DEALER, table), await count(FARMER, table)]).toEqual([table, 1, 1]);
      expect([table, await count(OTHER_DEALER, table), await count(OTHER_FARMER, table)]).toEqual([
        table,
        0,
        0,
      ]);
    }
  });

  it('lets only the dealer ask, and only for itself', async () => {
    await expect(insert(FARMER, 'dealer_link', link())).rejects.toThrow(/row-level security/);
    await expect(insert(OTHER_DEALER, 'dealer_link', link())).rejects.toThrow(/row-level security/);
    const agreed = { dealer_tenant_id: OTHER_DEALER, status: 'ACTIVE', linked_at: new Date() };
    await expect(insert(OTHER_DEALER, 'dealer_link', link(agreed))).rejects.toThrow(/row-level security/);
  });

  it('lets only the farm agree', async () => {
    const id = await insert(OTHER_DEALER, 'dealer_link', link({ dealer_tenant_id: OTHER_DEALER }));
    const agree = `UPDATE dealer_link SET status = 'ACTIVE', linked_at = now() WHERE id = $1::uuid`;
    await expect(run(OTHER_DEALER, agree, id)).rejects.toThrow(/Only the farm/);
    await run(FARMER, agree, id);
    await expect(
      run(OTHER_DEALER, `UPDATE dealer_link SET linked_at = NULL WHERE id = $1::uuid`, id),
    ).rejects.toThrow(/APPEND_ONLY|Only the farm/);
    await expect(
      run(
        OTHER_DEALER,
        `UPDATE dealer_link SET farmer_tenant_id = $2::uuid WHERE id = $1::uuid`,
        id,
        OTHER_FARMER,
      ),
    ).rejects.toThrow(/APPEND_ONLY/);
  });

  it('shows the sign-up job invitations without a farm only', async () => {
    const before = await count(SYSTEM_DB, 'dealer_link');
    expect(before).toBe(0);
    await insert(
      OTHER_DEALER,
      'dealer_link',
      link({ dealer_tenant_id: OTHER_DEALER, farmer_tenant_id: null }),
    );
    expect(await count(SYSTEM_DB, 'dealer_link')).toBe(1);
    expect(await count(SYSTEM_DB, 'dealer_ledger_entry')).toBe(0);
  });

  it.each([
    `UPDATE dealer_ledger_entry SET amount = 1`,
    `UPDATE dealer_ledger_entry SET balance_effect = 1`,
    `UPDATE dealer_ledger_entry SET note = 'x'`,
    `UPDATE dealer_ledger_line SET qty = 2`,
    `DELETE FROM dealer_ledger_entry`,
    `DELETE FROM dealer_ledger_line`,
    `DELETE FROM dealer_link`,
  ])('refuses the owner of the database %s', async (sql) => {
    await expect(admin.$executeRawUnsafe(sql)).rejects.toThrow(/APPEND_ONLY|not allowed/);
  });

  it('works out what each line adds to the debt', async () => {
    const own = async (over: Row): Promise<unknown> =>
      effectOf(await insert(DEALER, 'dealer_ledger_entry', entry(over)));
    expect(await own({ balance_effect: '5' })).toBe('1000.00');
    expect(await own({ type: 'PAYMENT' })).toBe('-1000.00');
    expect(await own({ type: 'DISCOUNT' })).toBe('-1000.00');
    expect(await own({ type: 'BUYBACK', buyback: '{}' })).toBe('-1000.00');
    expect(await own({ type: 'ADJUSTMENT', amount: '-70', note: 'x' })).toBe('-70.00');
  });

  it('takes a line back once, with the same amount, and the farm only its own', async () => {
    const payment = await insert(DEALER, 'dealer_ledger_entry', entry({ type: 'PAYMENT' }));
    const back = (over: Row = {}): Row =>
      entry({ type: 'REVERSAL', note: 'x', reversal_of: payment, ...over });
    await expect(insert(DEALER, 'dealer_ledger_entry', back({ amount: '999' }))).rejects.toThrow(/reversal/);
    await expect(
      insert(FARMER, 'dealer_ledger_entry', back({ created_by_tenant_id: FARMER })),
    ).rejects.toThrow(/reversal/);
    const reversal = await insert(DEALER, 'dealer_ledger_entry', back());
    expect(await effectOf(reversal)).toBe('1000.00');
    await expect(insert(DEALER, 'dealer_ledger_entry', back())).rejects.toThrow(/23505/);
    await expect(insert(DEALER, 'dealer_ledger_entry', back({ reversal_of: reversal }))).rejects.toThrow(
      /reversal/,
    );
    const [line1] = await run(DEALER, `SELECT version FROM dealer_ledger_entry WHERE id = $1::uuid`, payment);
    expect(line1?.['version']).toBe(2);
  });

  it('keeps each side to its own name and its own kinds of lines', async () => {
    await expect(insert(FARMER, 'dealer_ledger_entry', entry())).rejects.toThrow(/row-level security/);
    await expect(
      insert(FARMER, 'dealer_ledger_entry', entry({ created_by_tenant_id: FARMER, type: 'DISCOUNT' })),
    ).rejects.toThrow(/author_check/);
    await expect(
      insert(DEALER, 'dealer_ledger_entry', entry({ farmer_tenant_id: OTHER_FARMER })),
    ).rejects.toThrow(/foreign key/);
    await expect(insert(FARMER, 'dealer_ledger_line', line(supply, { line_no: 2 }))).rejects.toThrow(
      /row-level security/,
    );
  });

  it('lets the farm dispute, one at a time, and the dealer resolve it once', async () => {
    const state = async (): Promise<unknown> =>
      (
        await run(
          FARMER,
          `SELECT dispute_status::text AS s FROM dealer_ledger_entry WHERE id = $1::uuid`,
          supply,
        )
      )[0]?.['s'];
    expect(await state()).toBe('OPEN');
    await expect(insert(FARMER, 'ledger_dispute', dispute(supply))).rejects.toThrow(/23505/);
    await expect(
      insert(DEALER, 'ledger_dispute', dispute(supply, { raised_by_tenant_id: DEALER })),
    ).rejects.toThrow(/row-level security/);
    const resolve = `UPDATE ledger_dispute SET resolution = 'KEPT', resolution_note = 'ঠিক আছে',
                            resolved_by = $2::uuid, resolved_at = now() WHERE entry_id = $1::uuid RETURNING id`;
    expect(await run(FARMER, resolve, supply, user)).toEqual([]);
    expect(await run(DEALER, resolve, supply, user)).toHaveLength(1);
    expect(await state()).toBe('RESOLVED');
    await expect(run(DEALER, resolve, supply, user)).rejects.toThrow(/APPEND_ONLY/);
  });

  it('holds the feed of both sides back until a line is committed', async () => {
    const free = async (tenantId: string): Promise<unknown> =>
      (
        await admin.$queryRawUnsafe<Row[]>(
          `SELECT pg_try_advisory_xact_lock(1801, hashtext($1)) AS free`,
          tenantId,
        )
      )[0]?.['free'];
    await tenantDb.run(context(DEALER), async (tx) => {
      await insertRow(tx, 'dealer_ledger_entry', entry());
      expect([await free(DEALER), await free(FARMER), await free(OTHER_FARMER)]).toEqual([
        false,
        false,
        true,
      ]);
    });
    expect([await free(DEALER), await free(FARMER)]).toEqual([true, true]);
  });

  it('puts a line in the feed of both sides', async () => {
    const seq = async (tenantId: string): Promise<unknown> =>
      (await run(tenantId, `SELECT max(sync_seq)::text AS s FROM dealer_ledger_entry`))[0]?.['s'];
    const before = await seq(FARMER);
    await insert(DEALER, 'dealer_ledger_entry', entry());
    expect(await seq(FARMER)).not.toBe(before);
    expect(await seq(FARMER)).toBe(await seq(DEALER));
  });
});
