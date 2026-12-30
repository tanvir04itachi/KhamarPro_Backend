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

/** B23 tables beyond plain tenant isolation: value checks, records that are only cancelled, the feed. */
const TENANT = uuid7();

describe('Health tables (B23) as khamar_app', () => {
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

  /** Given on 11 December. */
  const WITHDRAWAL = { withdrawal_days: 7, withdrawal_until: '2026-12-18', withdrawal_verified: true };
  /** Seen, not given: none of the fields of goods. */
  const DISEASE = {
    type: 'DISEASE',
    item_id: null,
    product_name: null,
    qty: null,
    qty_unit: null,
    notes: 'x',
  };
  const CANCEL = `UPDATE health_event SET cancelled_at = now(), cancelled_by = created_by, cancel_reason = 'x'
                   WHERE id = $1::uuid`;

  it.each([
    ['schedule_task', { day: -1 }, /schedule_task_dates_check/],
    ['schedule_task', { due_until: '2026-12-10' }, /schedule_task_dates_check/],
    ['schedule_task', { done_at: '2026-12-11T00:00:00Z' }, /schedule_task_status_check/],
    ['schedule_task', { status: 'SKIPPED' }, /schedule_task_status_check/],
    ['schedule_task', { kind: 'CHECK', status: 'DONE' }, /schedule_task_status_check/],
    ['schedule_task', { reschedule_reason: 'x' }, /schedule_task_reschedule_check/],
    ['health_event', { dose: '1' }, /health_event_amounts_check/],
    ['health_event', { qty: '0' }, /health_event_amounts_check/],
    ['health_event', { qty_unit: null }, /health_event_amounts_check/],
    ['health_event', { duration_days: -1 }, /health_event_amounts_check/],
    ['health_event', { qty: null, qty_unit: null }, /health_event_stock_check/],
    ['health_event', { item_id: null, negative_stock_reason: 'x' }, /health_event_stock_check/],
    ['health_event', { cancel_reason: 'x' }, /health_event_cancel_check/],
    ['health_event', { withdrawal_days: 7 }, /health_event_withdrawal_check/],
    ['health_event', { product_name: null }, /health_event_disease_check/],
    ['health_event', { severity: 'MILD' }, /health_event_disease_check/],
    ['health_event', { notifiable_suspected: true }, /health_event_disease_check/],
    ['health_event', { type: 'DISEASE' }, /health_event_disease_check/],
    ['health_event', { ...DISEASE, notes: null }, /health_event_disease_check/],
    ['health_event', { ...DISEASE, symptom_ids: null }, /health_event_disease_check/],
    ['health_event', { ...DISEASE, product_name: 'x' }, /health_event_disease_check/],
    ['health_event', { ...DISEASE, withdrawal_verified: false }, /health_event_disease_check/],
    ['health_event', { withdrawal_until: '2026-12-18' }, /health_event_withdrawal_check/],
    ['health_event', { withdrawal_verified: true }, /health_event_withdrawal_check/],
    ['health_event', { ...WITHDRAWAL, withdrawal_verified: null }, /health_event_withdrawal_check/],
    ['health_event', { ...WITHDRAWAL, withdrawal_until: '2026-12-17' }, /health_event_withdrawal_check/],
    ['health_event', { ...WITHDRAWAL, duration_days: 3 }, /health_event_withdrawal_check/],
    ['health_event', { ...WITHDRAWAL, withdrawal_days: -1 }, /health_event_withdrawal_check/],
  ])('refuses %s %j', async (table, over, constraint) => {
    await expect(insert(table, over)).rejects.toThrow(constraint);
  });

  it('has no finished vaccination without its record, and one record per task', async () => {
    const eventId = await insert('health_event');
    const { batchId, createdBy } = await admin.healthEvent.findUniqueOrThrow({ where: { id: eventId } });
    const done = {
      batch_id: batchId,
      status: 'DONE',
      done_at: '2026-12-11T04:00:00Z',
      done_by: createdBy,
    };
    await expect(insert('schedule_task', done)).rejects.toThrow(/schedule_task_event_check/);
    await insert('schedule_task', { ...done, health_event_id: eventId });
    await expect(insert('schedule_task', { ...done, health_event_id: eventId, day: 18 })).rejects.toThrow(
      /Unique|unique|23505/,
    );
  });

  it('makes a task once per batch, item and day', async () => {
    const id = await insert('schedule_task');
    const { batchId } = await admin.scheduleTask.findUniqueOrThrow({ where: { id } });
    await expect(insert('schedule_task', { batch_id: batchId })).rejects.toThrow(/Unique|unique|23505/);
    await insert('schedule_task', { batch_id: batchId, day: 11 });
  });

  it('only cancels a health record, and once', async () => {
    const id = await insert('health_event', WITHDRAWAL);
    const shorter = "withdrawal_days = 1, withdrawal_until = '2026-12-12'";
    for (const change of ["product_name = 'y'", 'qty = 3', "event_date = '2026-12-12'", shorter]) {
      await expect(exec(`UPDATE health_event SET ${change} WHERE id = $1::uuid`, id)).rejects.toThrow(
        /APPEND_ONLY/,
      );
    }
    const before = await admin.healthEvent.findUniqueOrThrow({ where: { id } });
    expect(await exec(CANCEL, id)).toBe(1);
    const after = await admin.healthEvent.findUniqueOrThrow({ where: { id } });
    expect(after.version).toBe(before.version + 1);
    expect(after.syncSeq > before.syncSeq).toBe(true);
    await expect(exec(CANCEL, id)).rejects.toThrow(/APPEND_ONLY/);
  });

  it('takes a disease with symptoms or a note', async () => {
    await insert('health_event', DISEASE);
    const id = await insert('health_event', { ...DISEASE, notes: null, symptom_ids: [uuid7()] });
    await expect(exec("UPDATE health_event SET severity = 'MILD' WHERE id = $1::uuid", id)).rejects.toThrow(
      /APPEND_ONLY/,
    );
  });

  it('lets everybody read the offices, and only the platform write them', async () => {
    const office = { id: uuid7(), kind: 'LIVESTOCK', district: 'D', upazila: 'U' };
    const as = (role: string) => ({ tenantId: null, userId: null, role });
    await expect(tenantDb.run(A, (tx) => insertRow(tx, 'government_office', office))).rejects.toThrow(
      /row-level security/,
    );
    await tenantDb.run(as('SUPER_ADMIN'), (tx) => insertRow(tx, 'government_office', office));
    expect(await tenantDb.run(A, (tx) => tx.governmentOffice.count())).toBe(1);
    expect(await exec("UPDATE government_office SET phone = '1'")).toBe(0);
    expect(await exec('DELETE FROM government_office')).toBe(0);
  });

  it('never deletes a task or a record', async () => {
    const [taskId, eventId] = [await insert('schedule_task'), await insert('health_event')];
    expect(await exec('DELETE FROM schedule_task WHERE id = $1::uuid', taskId)).toBe(0);
    expect(await exec('DELETE FROM health_event WHERE id = $1::uuid', eventId)).toBe(0);
    await expect(
      admin.$executeRawUnsafe('DELETE FROM health_event WHERE id = $1::uuid', eventId),
    ).rejects.toThrow(/APPEND_ONLY/);
  });
});
