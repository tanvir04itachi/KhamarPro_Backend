import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { insertRow } from './sql';

/**
 * B14 tables beyond plain tenant isolation (the generator covers that): one active batch per exclusive
 * unit, value checks, append-only adjustments, and keys that keep a batch inside one tenant and farm.
 */
const TENANT_A = uuid7();
const TENANT_B = uuid7();
const FARM_A = uuid7();
const FARM_A2 = uuid7();
const FARM_B = uuid7();
const UNIT_A = uuid7();
const SPECIES = uuid7();
const OTHER_SPECIES = uuid7();
const OTHER_BREED = uuid7();

let codes = 0;
const batchValues = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuid7(),
  tenant_id: TENANT_A,
  farm_id: FARM_A,
  unit_id: UNIT_A,
  code: `BR-2612-${(codes += 1)}`,
  species_id: SPECIES,
  start_date: '2026-12-01',
  initial_qty: 1000,
  unit_cost: '40.00',
  ...over,
});

describe('Batch tables (B14) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;

  const A: DbContext = { tenantId: TENANT_A, userId: null, role: 'OWNER' };
  const insert = (table: string, values: Record<string, unknown>): Promise<string> =>
    tenantDb.run(A, (tx) => insertRow(tx, table, values));
  const exec = (sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(A, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    for (const id of [TENANT_A, TENANT_B]) {
      await insertRow(admin, 'tenant', { id, type: 'FARM', name: 'Tenant' });
    }
    for (const [id, tenant_id] of [
      [FARM_A, TENANT_A],
      [FARM_A2, TENANT_A],
      [FARM_B, TENANT_B],
    ]) {
      const place = { district: 'Gazipur', upazila: 'Sreepur' };
      await insertRow(admin, 'farm', { id, tenant_id, name: 'Farm', type: 'MIXED', ...place });
    }
    await insertRow(admin, 'unit', {
      id: UNIT_A,
      tenant_id: TENANT_A,
      farm_id: FARM_A,
      name: 'Shed',
      type: 'SHED',
      capacity: 1000,
      area_value: '1200',
      area_unit: 'SQFT',
      area_sqm: '111.484',
    });
    for (const [id, code] of [
      [SPECIES, 'BROILER'],
      [OTHER_SPECIES, 'SONALI'],
    ]) {
      const names = { name_bn: 'মুরগি', name_en: 'Chicken' };
      await insertRow(admin, 'species', { id, code, category: code, species_group: 'POULTRY', ...names });
    }
    await insertRow(admin, 'breed', { id: OTHER_BREED, species_id: OTHER_SPECIES, name: 'Sonali' });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('takes one active batch in an exclusive unit, and another once it closed (INV-03)', async () => {
    const first = await insert('batch', batchValues({ exclusive_unit_id: UNIT_A }));
    await expect(insert('batch', batchValues({ exclusive_unit_id: UNIT_A }))).rejects.toThrow(/23505/);
    await insert('batch', batchValues()); // a unit that takes several
    await exec(
      `UPDATE batch SET status = 'CLOSED', closed_at = now(), close_grace_until = now() WHERE id = $1::uuid`,
      first,
    );
    await insert('batch', batchValues({ exclusive_unit_id: UNIT_A }));
  });

  it('keeps the code unique in the tenant', async () => {
    await insert('batch', batchValues({ code: 'BR-2611-01' }));
    await expect(insert('batch', batchValues({ code: 'BR-2611-01' }))).rejects.toThrow(/23505/);
  });

  it.each([
    [{ initial_qty: 0 }, /batch_initial_qty_check/],
    [{ unit_cost: '-1' }, /batch_unit_cost_check/],
    [{ initial_avg_weight_kg: '0' }, /batch_initial_weight_check/],
    [{ exclusive_unit_id: uuid7() }, /batch_exclusive_unit_check/],
    [{ status: 'CLOSED' }, /batch_closed_check/],
    [{ closed_at: '2026-12-01T00:00:00Z' }, /batch_closed_check/],
    [{ template_snapshot: { version: 1 } }, /batch_template_check/],
    [{ farm_id: FARM_A2 }, /batch_tenant_id_farm_id_unit_id_fkey/],
    [{ farm_id: FARM_B }, /batch_tenant_id_farm_id_unit_id_fkey/],
    [{ breed_id: OTHER_BREED }, /batch_species_id_breed_id_fkey/],
  ])('refuses %j', async (over, constraint) => {
    await expect(insert('batch', batchValues(over))).rejects.toThrow(constraint);
  });

  it('never hard-deletes a batch and moves its change feed', async () => {
    const id = await insert('batch', batchValues());
    const read = () => admin.batch.findUniqueOrThrow({ where: { id } });
    const before = await read();
    await exec(`UPDATE batch SET notes = 'x' WHERE id = $1::uuid`, id);
    const after = await read();
    expect(after.version).toBe(before.version + 1);
    expect(after.syncSeq > before.syncSeq).toBe(true);
    expect(await exec('DELETE FROM batch WHERE id = $1::uuid', id)).toBe(0);
  });

  it('keeps adjustments append-only and explained, even for the superuser (AC-13)', async () => {
    const row = {
      tenant_id: TENANT_A,
      batch_id: await insert('batch', batchValues()),
      kind: 'POST_CLOSE',
      created_at: new Date(),
    };
    const id = await insert('batch_adjustment', { id: uuid7(), ...row, reason: 'Counted again' });
    expect(await exec(`UPDATE batch_adjustment SET reason = 'x' WHERE id = $1::uuid`, id)).toBe(0);
    await expect(
      admin.$executeRawUnsafe(`UPDATE batch_adjustment SET reason = 'x' WHERE id = $1::uuid`, id),
    ).rejects.toThrow(/APPEND_ONLY/);
    await expect(
      admin.$executeRawUnsafe('DELETE FROM batch_adjustment WHERE id = $1::uuid', id),
    ).rejects.toThrow(/APPEND_ONLY/);
    await expect(insert('batch_adjustment', { id: uuid7(), ...row, reason: ' ' })).rejects.toThrow(
      /batch_adjustment_reason_check/,
    );
    await expect(
      insert('batch_adjustment', { id: uuid7(), ...row, kind: 'PLACEMENT', reason: 'x' }),
    ).rejects.toThrow(/batch_adjustment_changes_check/);
  });

  it('never stores a population below zero (INV-01)', async () => {
    const kpi = {
      tenant_id: TENANT_A,
      batch_id: await insert('batch', batchValues()),
      as_of: '2026-12-01',
      age_days: 0,
      population: -1,
      cum_mortality: 0,
      cum_culls: 0,
      lost_units: 0,
      sold_units: 0,
      mortality_pct: '0',
      livability_pct: '100',
      cum_feed_kg: '0',
      cost_to_date: '0',
    };
    await expect(insert('batch_kpi', kpi)).rejects.toThrow(/batch_kpi_counts_check/);
  });
});
