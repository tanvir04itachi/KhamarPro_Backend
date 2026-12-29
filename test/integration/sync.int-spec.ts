import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '../../src/infrastructure/prisma/tenant-prisma.service';
import { SyncRepository } from '../../src/modules/sync/repositories/sync.repository';
import { uuid7 } from '../../src/shared';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';
import { insertRow } from './rls/sql';

/** B18 at the database: the feed has no gaps, field versions, the op log and the revocation markers. */
const [A, B] = [uuid7(), uuid7()];

describe('Sync tables and triggers (B18) as khamar_app', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let sync: SyncRepository;
  const as = (tenantId: string) => ({ tenantId, userId: null, role: 'OWNER' });

  const farm = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: uuid7(),
    tenant_id: A,
    name: 'Farm',
    type: 'POULTRY',
    district: 'Gazipur',
    upazila: 'Sreepur',
    ...over,
  });
  const loggedOp = (opId: string, tenantId = A) => ({
    opId,
    tenantId,
    deviceId: uuid7(),
    entity: 'farm',
    recordId: uuid7(),
    status: 'APPLIED' as const,
    serverVersion: 1,
    changed: true,
    createdAt: new Date(),
  });

  beforeAll(async () => {
    db = await startTestDatabase();
    admin = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);
    sync = new SyncRepository(app as PrismaService);
    for (const id of [A, B]) await insertRow(admin, 'tenant', { id, type: 'FARM', name: id });
  });

  afterAll(async () => {
    await app?.$disconnect();
    await admin?.$disconnect();
    await db?.stop();
  });

  it('shows a writer that has drawn a number but not committed, only in its own tenant', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let written = (): void => undefined;
    const started = new Promise<void>((resolve) => (written = resolve));
    const slow = tenantDb.run(as(A), async (tx) => {
      await insertRow(tx, 'farm', farm());
      written();
      await held;
    });
    await started;
    // A later write commits first: a token at its number would skip the open one.
    await tenantDb.run(as(A), (tx) => insertRow(tx, 'farm', farm()));
    try {
      expect(await sync.busyTenants([A, B])).toEqual([A]);
    } finally {
      release();
      await slow;
    }
    expect(await sync.busyTenants([A, B])).toEqual([]);
    const { _max } = await admin.farm.aggregate({ _max: { syncSeq: true } });
    expect(await sync.lastSeq()).toBe(_max.syncSeq);
  });

  it('keeps the version of the last change of each column', async () => {
    const row = farm();
    const id = String(row['id']);
    const versions = () => tenantDb.run(as(A), (tx) => sync.versionsOf(tx, 'farm', A, id));
    await tenantDb.run(as(A), (tx) => insertRow(tx, 'farm', row));
    expect(await versions()).toEqual({ version: 1, fields: {} });
    const update = (data: object) => tenantDb.run(as(A), (tx) => tx.farm.update({ where: { id }, data }));
    await update({ name: 'X', district: 'Gazipur' });
    await update({ district: 'Khulna' });
    await update({ name: 'Y' });
    expect(await versions()).toEqual({ version: 4, fields: { name: 4, district: 3 } });
    expect(await tenantDb.run(as(B), (tx) => sync.versionsOf(tx, 'farm', B, id))).toBeNull();
  });

  it('logs an op once, also when another tenant used the id', async () => {
    const opId = uuid7();
    const log = (tenant: string) => tenantDb.run(as(tenant), (tx) => sync.logOp(tx, loggedOp(opId, tenant)));
    expect(await log(A)).toBe(true);
    expect(await log(A)).toBe(false);
    expect(await log(B)).toBe(false);
    expect(await tenantDb.run(as(B), (tx) => sync.loggedOp(tx, B, opId))).toBeNull();
  });

  it('never changes a logged op and refuses other states', async () => {
    const opId = uuid7();
    await tenantDb.run(as(A), (tx) => sync.logOp(tx, loggedOp(opId)));
    const { count } = await tenantDb.run(as(A), (tx) =>
      tx.syncOpLog.updateMany({ where: { opId }, data: { status: 'MERGED' } }),
    );
    expect(count).toBe(0);
    const rejected = { ...loggedOp(uuid7()), status: 'REJECTED' as 'APPLIED' };
    await expect(tenantDb.run(as(A), (tx) => sync.logOp(tx, rejected))).rejects.toThrow(/status_check/);
  });

  it('lets the grantor mark a withdrawal and only the grantee read it', async () => {
    const seq = await sync.lastSeq();
    const mark = (tenant: string) =>
      tenantDb.run(
        as(tenant),
        (tx) => tx.$executeRaw`
          INSERT INTO revocation_marker (id, grantee_tenant_id, grantor_tenant_id, created_at)
          VALUES (${uuid7()}::uuid, ${B}::uuid, ${A}::uuid, now())`,
      );
    await expect(mark(B)).rejects.toThrow(/row-level security/);
    await mark(A);
    const upTo = await sync.lastSeq();
    expect(upTo).toBeGreaterThan(seq);
    const seen = (tenant: string) => tenantDb.run(as(tenant), (tx) => sync.revokedGrantors(tx, B, seq, upTo));
    expect(await seen(B)).toEqual([A]);
    expect(await seen(A)).toEqual([]);
  });

  describe('withCommitHook', () => {
    const save = (id: string) =>
      tenantDb.run(as(A), async (tx) => {
        await insertRow(tx, 'farm', farm({ id }));
        return id;
      });

    it('saves the rows of the hook with the write, or neither', async () => {
      const [ok, failed] = [uuid7(), uuid7()];
      await tenantDb.withCommitHook(
        async (tx, result) => {
          expect(result).toBe(ok);
          await sync.logOp(tx, loggedOp(ok));
        },
        () => save(ok),
      );
      expect(await admin.syncOpLog.count({ where: { opId: ok } })).toBe(1);
      const refuse = () => Promise.reject(new Error('no'));
      await expect(tenantDb.withCommitHook(refuse, () => save(failed))).rejects.toThrow('no');
      expect(await admin.farm.count({ where: { id: { in: [ok, failed] } } })).toBe(1);
    });

    it('refuses a write that makes a second transaction', async () => {
      const write = async (): Promise<void> => {
        await save(uuid7());
        await save(uuid7());
      };
      const hook = () => Promise.resolve();
      await expect(tenantDb.withCommitHook(hook, write)).rejects.toThrow(/more than one transaction/);
      await save(uuid7());
    });
  });
});
