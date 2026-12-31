import { PrismaClient } from '@prisma/client';

import { SYSTEM_DB, TenantPrismaService } from '../../../src/infrastructure/prisma';
import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { type DbContext } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { SmsUsageRepository } from '../../../src/modules/notifications/repositories/sms-usage.repository';
import { uuid7 } from '../../../src/shared';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_FACTORIES, type RlsFactoryContext } from './factories';
import { insertRow } from './sql';

/** B27 tables beyond plain tenant isolation: what a row may say, who deletes it, and the SMS quota. */
const TENANT = uuid7();

describe('Notification tables (B27) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  const A: DbContext = { tenantId: TENANT, userId: null, role: 'OWNER' };

  const insert = (table: string, over: Record<string, unknown> = {}): Promise<string> =>
    tenantDb.run(A, async (tx) => {
      const ctx: RlsFactoryContext = {
        tenantId: TENANT,
        insert: (t, v) => insertRow(tx, t, v),
        insertPlatform: (t, v) => insertRow(admin, t, v),
      };
      return insertRow(tx, table, { tenant_id: TENANT, ...(await RLS_FACTORIES[table]?.(ctx)), ...over });
    });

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

  const AT = '2026-12-11T12:00:00Z';

  it.each([
    [{ reason: 'OTHER' }, /notification_reason_check/],
    [{ params: [] }, /notification_params_check/],
    [{ status: 'SENT' }, /notification_status_check/],
    [{ sent_at: AT }, /notification_status_check/],
    [{ status: 'DELIVERED', sent_at: AT }, /notification_status_check/],
    [{ read_at: AT }, /notification_channel_check/],
    [{ segments: 1 }, /notification_channel_check/],
    [{ channel: 'SMS', segments: 0 }, /notification_channel_check/],
    [{ attempts: -1 }, /notification_channel_check/],
  ])('refuses a notification with %j', async (over, message) => {
    await expect(insert('notification', over)).rejects.toThrow(message);
  });

  it('takes what was sent, delivered and read', async () => {
    await insert('notification', { status: 'DELIVERED', sent_at: AT, delivered_at: AT });
    await insert('notification', { channel: 'IN_APP', status: 'SENT', sent_at: AT, read_at: AT });
    await insert('notification', { channel: 'SMS', segments: 2 });
  });

  it.each([
    [{ month: '2026-13' }, /sms_usage_values_check/],
    [{ segments_sent: -1 }, /sms_usage_values_check/],
    [{ quota: -1 }, /sms_usage_values_check/],
  ])('refuses SMS usage with %j', async (over, message) => {
    await expect(insert('sms_usage', over)).rejects.toThrow(message);
  });

  it('only the cleanup deletes notifications', async () => {
    await insert('notification');
    expect(await tenantDb.run(A, (tx) => tx.$executeRawUnsafe('DELETE FROM notification'))).toBe(0);
    expect(await tenantDb.run(SYSTEM_DB, (tx) => tx.$executeRawUnsafe('DELETE FROM notification'))).toBe(4);
  });

  it('messages at the same time never go over the quota together', async () => {
    const usage = new SmsUsageRepository();
    const month = '2026-11';
    const now = new Date(AT);
    const take = (segments: number) => tenantDb.run(A, (tx) => usage.take(tx, TENANT, month, segments, now));
    expect(await take(2)).toBe(true);
    await admin.smsUsage.updateMany({ where: { month }, data: { quota: 9 } });
    const taken = await Promise.all(Array.from({ length: 6 }, () => take(2)));
    expect(taken.filter(Boolean)).toHaveLength(3);
    expect(await take(1)).toBe(true);
    expect(await take(1)).toBe(false);
    await tenantDb.run(A, (tx) => usage.giveBack(tx, TENANT, month, 2));
    expect(await tenantDb.run(A, (tx) => usage.of(tx, TENANT, month))).toEqual({ segmentsSent: 7, quota: 9 });
  });
});
