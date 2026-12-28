import { PrismaClient } from '@prisma/client';

import { seedCatalog } from '../../../prisma/seed/catalog';
import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService, type TxClient } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { testMobile } from './factories';
import { insertRow } from './sql';

const TABLES = [
  'species',
  'breed',
  'batch_template',
  'batch_template_version',
  'symptom',
  'mortality_cause',
  'product',
  'unit_conversion',
  'alert_rule_default',
  'system_setting',
];

/** B13 platform tables: open to read, closed to write for tenants, version bumps, checks and the seed. */
describe('Catalog tables (B13) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;

  const as = <T>(role: string | null, fn: (tx: TxClient) => Promise<T>): Promise<T> =>
    tenantDb.run({ tenantId: null, userId: null, role }, fn);
  const version = async (): Promise<string> =>
    (await app.systemSetting.findUniqueOrThrow({ where: { key: 'catalog_version' } })).value as string;
  const productRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: uuid7(),
    type: 'MEDICINE',
    name: `Product ${uuid7()}`,
    ...over,
  });

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    await seedCatalog(app);
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it.each(TABLES)('lets everyone read %s, and no farm role change it', async (table) => {
    const count = (tx: TxClient) =>
      tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    expect((await as(null, count))[0]?.n).toBeGreaterThan(0);
    for (const role of ['OWNER', 'AUTH', null]) {
      expect(await as(role, (tx) => tx.$executeRawUnsafe(`UPDATE ${table} SET updated_at = now()`))).toBe(0);
      expect(await as(role, (tx) => tx.$executeRawUnsafe(`DELETE FROM ${table}`))).toBe(0);
    }
  });

  it('refuses inserts from a farm role and accepts them from an expert', async () => {
    await expect(as('OWNER', (tx) => insertRow(tx, 'product', productRow()))).rejects.toThrow(
      /row-level security/,
    );
    await expect(
      as('EXPERT_REVIEWER', (tx) => insertRow(tx, 'product', productRow())),
    ).resolves.toBeDefined();
  });

  it('bumps catalog_version once per changing transaction, and not for an unchanged row', async () => {
    const before = await version();
    await as('SUPER_ADMIN', (tx) => tx.$executeRaw`UPDATE symptom SET code = code`);
    expect(await version()).toBe(before);

    await as('SUPER_ADMIN', async (tx) => {
      await insertRow(tx, 'product', productRow());
      await insertRow(tx, 'product', productRow());
    });
    const after = await version();
    const [day, n] = before.split('.');
    // The next number, or .1 when the Dhaka date changed during the run.
    expect([`${day}.${Number(n) + 1}`, `${after.split('.')[0]}.1`]).toContain(after);
    expect(after).not.toBe(before);
    expect(after).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });

  it('keeps every bump when transactions change the catalog at once', async () => {
    const before = await version();
    await Promise.all([1, 2, 3].map(() => as('SUPER_ADMIN', (tx) => insertRow(tx, 'product', productRow()))));
    const step = (v: string): number => Number(v.split('.')[1]);
    const after = await version();
    if (after.split('.')[0] === before.split('.')[0]) expect(step(after)).toBe(step(before) + 3);
    expect(after).not.toBe(before);
  });

  it('only marks a product verified with its days, reviewer and date (FR-HLT-18)', async () => {
    const reviewer = await insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });
    const add = (over: Record<string, unknown>) =>
      as('EXPERT_REVIEWER', (tx) =>
        insertRow(tx, 'product', productRow({ withdrawal_verified: true, ...over })),
      );
    const review = { verified_by: reviewer, verified_at: new Date() };
    await expect(add({ withdrawal_days: 7 })).rejects.toThrow(/product_verified_check/);
    await expect(add(review)).rejects.toThrow(/product_verified_check/);
    await expect(add({ withdrawal_days: 7, ...review })).resolves.toBeDefined();
  });

  it('refuses an approved template version without a reviewer, and an active version that is missing', async () => {
    await expect(
      as('SUPER_ADMIN', (tx) => tx.$executeRaw`UPDATE batch_template_version SET status = 'APPROVED'`),
    ).rejects.toThrow(/approval_check/);
    await expect(
      as('SUPER_ADMIN', (tx) => tx.$executeRaw`UPDATE batch_template SET active_version = 9`),
    ).rejects.toThrow(/active_version_fkey/);
  });

  it('allows one general conversion and one general alert rule', async () => {
    await expect(
      as('SUPER_ADMIN', (tx) =>
        insertRow(tx, 'unit_conversion', { id: uuid7(), from_unit: 'MAUND', to_unit: 'KG', factor: '40' }),
      ),
    ).rejects.toThrow(/23505/);
    await expect(
      as('SUPER_ADMIN', (tx) =>
        insertRow(tx, 'alert_rule_default', { id: uuid7(), type: 'EXPIRY', params: {}, severity: 'INFO' }),
      ),
    ).rejects.toThrow(/23505/);
  });

  it('seeds again without changes, repairs a draft and leaves expert data alone', async () => {
    const before = await version();
    expect(await seedCatalog(app)).toBe(0);
    expect(await version()).toBe(before);

    const reviewer = await insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });
    await as('EXPERT_REVIEWER', async (tx) => {
      await tx.$executeRaw`UPDATE batch_template_version SET source = 'edited' WHERE status = 'DRAFT'`;
      await tx.$executeRaw`
        UPDATE batch_template_version SET status = 'APPROVED', approved_by = ${reviewer}::uuid,
               approved_at = now(), effective_from = '2026-12-28'
        WHERE template_id = (SELECT id FROM batch_template WHERE name = 'Sonali')`;
      await tx.$executeRaw`
        UPDATE product SET withdrawal_days = 7, withdrawal_verified = true, verified_by = ${reviewer}::uuid,
               verified_at = now() WHERE name = 'Tylosin'`;
    });
    expect(await seedCatalog(app)).toBe(1);
    const versions = await app.batchTemplate.findMany({
      include: { active: true },
      orderBy: { name: 'asc' },
    });
    expect(versions.map((t) => [t.name, t.active?.status])).toEqual([
      ['Broiler', 'DRAFT'],
      ['Sonali', 'APPROVED'],
    ]);
    expect(versions[0]?.active?.source).toMatch(/^PLACEHOLDER/);
    expect(versions[1]?.active?.source).toBe('edited');
    const tylosin = await app.product.findFirstOrThrow({ where: { name: 'Tylosin' } });
    expect(tylosin.withdrawalDays).toBe(7);
  });
});
