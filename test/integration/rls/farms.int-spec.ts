import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { testMobile } from './factories';
import { insertRow } from './sql';

/**
 * B12 tables beyond plain tenant isolation (the generator covers that): the change feed trigger, no hard
 * delete, the append-only status log, and foreign keys that keep units and assignments inside one tenant
 * and farm. Connects as khamar_app unless a fixture or trigger needs the superuser.
 */
const TENANT_A = uuid7();
const TENANT_B = uuid7();
const FARM_A = uuid7();
const FARM_A2 = uuid7();
const FARM_B = uuid7();
const UNIT_A = uuid7();

const unitValues = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuid7(),
  tenant_id: TENANT_A,
  farm_id: FARM_A,
  name: 'Shed',
  type: 'SHED',
  capacity: 1000,
  area_value: '1200',
  area_unit: 'SQFT',
  area_sqm: '111.484',
  ...over,
});

describe('Farm and unit tables (B12) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let membershipId: string;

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
    await insertRow(admin, 'unit', unitValues({ id: UNIT_A }));
    const userId = await insertRow(admin, 'app_user', { id: uuid7(), mobile: testMobile() });
    const member = { tenant_id: TENANT_A, user_id: userId, role: 'WORKER' };
    membershipId = await insertRow(admin, 'membership', { id: uuid7(), ...member });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it.each(['farm', 'unit'])('bumps version and sync_seq on every write to %s', async (table) => {
    const id = table === 'farm' ? FARM_A : UNIT_A;
    const read = () =>
      tenantDb.run(A, (tx) =>
        tx.$queryRawUnsafe<{ version: number; sync_seq: bigint }[]>(
          `SELECT version, sync_seq FROM ${table} WHERE id = $1::uuid`,
          id,
        ),
      );
    const [before] = await read();
    await exec(`UPDATE ${table} SET name = 'Renamed' WHERE id = $1::uuid`, id);
    const [after] = await read();
    expect(before?.sync_seq).toBeGreaterThan(0n);
    expect(after?.version).toBe((before?.version ?? 0) + 1);
    expect(after?.sync_seq).toBeGreaterThan(before?.sync_seq ?? 0n);
  });

  it('never hard-deletes a farm or a unit', async () => {
    expect(await exec('DELETE FROM unit WHERE id = $1::uuid', UNIT_A)).toBe(0);
    expect(await exec('DELETE FROM farm WHERE id = $1::uuid', FARM_A2)).toBe(0);
  });

  it('keeps the status log append-only, even for the superuser', async () => {
    const row = { tenant_id: TENANT_A, unit_id: UNIT_A, changed_at: new Date() };
    const id = await insert('unit_status_log', {
      id: uuid7(),
      ...row,
      from_status: 'EMPTY',
      to_status: 'ACTIVE',
    });
    expect(await exec(`UPDATE unit_status_log SET note = 'x' WHERE id = $1::uuid`, id)).toBe(0);
    await expect(
      admin.$executeRawUnsafe(`UPDATE unit_status_log SET note = 'x' WHERE id = $1::uuid`, id),
    ).rejects.toThrow(/APPEND_ONLY/);
    await expect(
      admin.$executeRawUnsafe('DELETE FROM unit_status_log WHERE id = $1::uuid', id),
    ).rejects.toThrow(/APPEND_ONLY/);
    await expect(
      insert('unit_status_log', { id: uuid7(), ...row, from_status: 'EMPTY', to_status: 'EMPTY' }),
    ).rejects.toThrow(/unit_status_log_change_check/);
  });

  it('keeps units and assignments inside one tenant and farm', async () => {
    await expect(insert('unit', unitValues({ farm_id: FARM_B }))).rejects.toThrow(
      /unit_tenant_id_farm_id_fkey/,
    );
    const access = { tenant_id: TENANT_A, membership_id: membershipId };
    await expect(insert('farm_access', { id: uuid7(), ...access, farm_id: FARM_B })).rejects.toThrow(
      /farm_access_tenant_id_farm_id_fkey/,
    );
    await expect(
      insert('farm_access', { id: uuid7(), ...access, farm_id: FARM_A2, unit_id: UNIT_A }),
    ).rejects.toThrow(/farm_access_tenant_id_farm_id_unit_id_fkey/);
    await insert('farm_access', { id: uuid7(), ...access, farm_id: FARM_A, unit_id: UNIT_A });
  });

  it('checks values: shed capacity, positive area, a complete location', async () => {
    await expect(insert('unit', unitValues({ capacity: null }))).rejects.toThrow(/unit_capacity_check/);
    await insert('unit', unitValues({ type: 'POND', capacity: null }));
    await expect(insert('unit', unitValues({ capacity: 0 }))).rejects.toThrow(/unit_capacity_check/);
    await expect(insert('unit', unitValues({ area_value: '0' }))).rejects.toThrow(/unit_area_check/);
    await expect(exec(`UPDATE farm SET geo_lat = 24 WHERE id = $1::uuid`, FARM_A)).rejects.toThrow(
      /farm_geo_check/,
    );
  });
});
