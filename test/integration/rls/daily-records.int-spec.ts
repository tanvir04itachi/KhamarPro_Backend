import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import {
  type DbContext,
  TenantPrismaService,
} from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext } from './factories';
import { insertRow } from './sql';

/**
 * B15, B16 and B17 tables beyond plain tenant isolation (the generator covers that): value checks, append-only causes
 * and edits, and keys that keep a child row on the batch and day of its entry.
 */
const TENANT = uuid7();

describe('Daily record tables (B15–B17) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  const A: DbContext = { tenantId: TENANT, userId: null, role: 'OWNER' };

  /** Inserts the valid factory row with some values changed. */
  const insert = (table: string, over: Record<string, unknown> = {}): Promise<string> =>
    tenantDb.run(A, async (tx) => {
      const ctx: RlsFactoryContext = {
        tenantId: TENANT,
        insert: (t, v) => insertRow(tx, t, v),
        insertPlatform: (t, v) => insertRow(admin, t, v),
      };
      const row = await RLS_FACTORIES[table]?.(ctx);
      return insertRow(tx, table, { tenant_id: TENANT, ...row, ...over });
    });
  const exec = (sql: string, ...params: unknown[]): Promise<number> =>
    tenantDb.run(A, (tx) => tx.$executeRawUnsafe(sql, ...params));

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    await insertRow(admin, 'tenant', { id: TENANT, type: 'FARM', name: 'Tenant' });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it.each([
    ['daily_record_entry', { mortality: -1 }, /daily_record_entry_counts_check/],
    ['daily_record_entry', { water_l: '-1' }, /daily_record_entry_counts_check/],
    ['daily_record_entry', { temp_c: '61' }, /daily_record_entry_climate_check/],
    ['daily_record_entry', { humidity_pct: '100.01' }, /daily_record_entry_climate_check/],
    ['daily_record_entry', { late_reason: ' ' }, /daily_record_entry_late_check/],
    ['daily_record_entry', { is_late: false }, /daily_record_entry_late_check/],
    ['daily_record', { mortality: -1 }, /daily_record_counts_check/],
    ['mortality_detail', { count: 0 }, /mortality_detail_count_check/],
    ['mortality_detail', { record_date: '2026-12-03' }, /mortality_detail_.*fkey/],
    ['late_entry_approval', { status: 'APPROVED' }, /late_entry_approval_decision_check/],
    ['late_entry_approval', { decided_at: '2026-12-03T00:00:00Z' }, /late_entry_approval_decision_check/],
    ['power_outage', { end_at: '2026-12-02T05:30:00Z' }, /power_outage_times_check/],
    ['power_outage', { generator_minutes: -1 }, /power_outage_amounts_check/],
    ['power_outage', { fuel_cost: '-0.01' }, /power_outage_amounts_check/],
    ['sample', { sample_count: 3 }, /sample_individual_check/],
    ['sample', { individual_weights_kg: ['0', '0.4'] }, /sample_individual_check/],
    ['sample', { individual_weights_kg: null }, /sample_individual_check/],
    ['sample', { total_weight_kg: '0' }, /sample_weights_check/],
    ['sample', { sample_count: 0, individual_weights_kg: [] }, /sample_weights_check/],
    ['mortality_detail', { media_ids: null }, /mortality_detail_media_check/],
    ['media', { size_bytes: 0 }, /media_file_check/],
    ['media', { sha256: 'ABC' }, /media_file_check/],
    ['media', { status: 'READY' }, /media_stored_check/],
    ['media', { storage_key: 'k' }, /media_stored_check/],
    ['media_upload', { received: [2] }, /media_upload_chunks_check/],
    ['media_upload', { received: [-1] }, /media_upload_chunks_check/],
    ['media_upload', { received: null }, /media_upload_chunks_check/],
  ])('refuses %s %j', async (table, over, constraint) => {
    await expect(insert(table, over)).rejects.toThrow(constraint);
  });

  it.each(['mortality_detail', 'daily_record_revision', 'sample'])('keeps %s append-only', async (table) => {
    const id = await insert(table);
    expect(await exec(`DELETE FROM ${table} WHERE id = $1::uuid`, id)).toBe(0);
    for (const sql of [`UPDATE ${table} SET id = id`, `DELETE FROM ${table}`]) {
      await expect(admin.$executeRawUnsafe(`${sql} WHERE id = $1::uuid`, id)).rejects.toThrow(/APPEND_ONLY/);
    }
  });

  it('never hard-deletes an entry and moves its change feed', async () => {
    const id = await insert('daily_record_entry');
    const read = () => admin.dailyRecordEntry.findUniqueOrThrow({ where: { id } });
    const before = await read();
    await exec('UPDATE daily_record_entry SET mortality = 1 WHERE id = $1::uuid', id);
    const after = await read();
    expect(after.version).toBe(before.version + 1);
    expect(after.syncSeq > before.syncSeq).toBe(true);
    expect(await exec('DELETE FROM daily_record_entry WHERE id = $1::uuid', id)).toBe(0);
  });
});
