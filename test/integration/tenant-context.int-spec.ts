import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '../../src/infrastructure/prisma/tenant-prisma.service';
import { startTestDatabase, type TestDatabase } from '../helpers/testcontainers';

/**
 * B05 "done when": set_config is applied inside the transaction, as khamar_app, and RLS built from
 * the base migration's helpers isolates tenants (DatabaseSchema §1.3–1.4).
 */
const TENANT_A = '01900000-0000-7000-8000-00000000000a';
const TENANT_B = '01900000-0000-7000-8000-00000000000b';
const USER_A = '01900000-0000-7000-8000-0000000000aa';

describe('TenantPrismaService against Postgres (khamar_app)', () => {
  let db: TestDatabase;
  let owner: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;

  beforeAll(async () => {
    db = await startTestDatabase();
    owner = new PrismaClient({ datasourceUrl: db.ownerUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    tenantDb = new TenantPrismaService(app as PrismaService);

    // A probe table built exactly like a feature table: syncable, RLS forced, tenant policy.
    await owner.$executeRawUnsafe(`
      CREATE TABLE rls_probe (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        note text NOT NULL,
        version int NOT NULL DEFAULT 1,
        sync_seq bigint NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await owner.$executeRawUnsafe(
      `CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON rls_probe FOR EACH ROW EXECUTE FUNCTION trg_sync_bump()`,
    );
    await owner.$executeRawUnsafe(`ALTER TABLE rls_probe ENABLE ROW LEVEL SECURITY`);
    await owner.$executeRawUnsafe(`ALTER TABLE rls_probe FORCE ROW LEVEL SECURITY`);
    await owner.$executeRawUnsafe(
      `CREATE POLICY tenant_isolation ON rls_probe USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())`,
    );
    await owner.$executeRawUnsafe(`
      CREATE TABLE append_probe (id serial PRIMARY KEY, note text NOT NULL)`);
    await owner.$executeRawUnsafe(
      `CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON append_probe FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation()`,
    );
  });

  afterAll(async () => {
    await app?.$disconnect();
    await owner?.$disconnect();
    await db?.stop();
  });

  it('connects as khamar_app, which cannot bypass RLS', async () => {
    const rows = await app.$queryRaw<{ user: string; bypass: boolean }[]>`
      SELECT current_user AS "user", rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
    expect(rows).toEqual([{ user: 'khamar_app', bypass: false }]);
  });

  it('applies tenant, user and role inside the transaction only', async () => {
    const inside = await tenantDb.run(
      { tenantId: TENANT_A, userId: USER_A, role: 'OWNER' },
      (tx) =>
        tx.$queryRaw<{ t: string | null; u: string | null; r: string | null }[]>`
        SELECT app_tenant()::text AS t, app_user()::text AS u, app_role() AS r`,
    );
    expect(inside).toEqual([{ t: TENANT_A, u: USER_A, r: 'OWNER' }]);

    const after = await app.$queryRaw<{ t: string | null }[]>`SELECT app_tenant()::text AS t`;
    expect(after).toEqual([{ t: null }]);
  });

  it('isolates tenants through RLS and bumps version and sync_seq on write', async () => {
    const ctxA = { tenantId: TENANT_A, userId: USER_A, role: 'OWNER' };
    const ctxB = { tenantId: TENANT_B, userId: null, role: 'OWNER' };

    await tenantDb.run(
      ctxA,
      (tx) => tx.$executeRaw`INSERT INTO rls_probe (tenant_id, note) VALUES (${TENANT_A}::uuid, 'a')`,
    );

    const seenByB = await tenantDb.run(
      ctxB,
      (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM rls_probe`,
    );
    expect(Number(seenByB[0]?.n)).toBe(0);
    const updatedByB = await tenantDb.run(ctxB, (tx) => tx.$executeRaw`UPDATE rls_probe SET note = 'x'`);
    expect(updatedByB).toBe(0);
    const deletedByB = await tenantDb.run(ctxB, (tx) => tx.$executeRaw`DELETE FROM rls_probe`);
    expect(deletedByB).toBe(0);

    await expect(
      tenantDb.run(
        ctxB,
        (tx) => tx.$executeRaw`INSERT INTO rls_probe (tenant_id, note) VALUES (${TENANT_A}::uuid, 'forged')`,
      ),
    ).rejects.toThrow(/row-level security/);

    const noContext = await app.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM rls_probe`;
    expect(Number(noContext[0]?.n)).toBe(0);

    const before = await tenantDb.run(
      ctxA,
      (tx) => tx.$queryRaw<{ version: number; sync_seq: bigint }[]>`SELECT version, sync_seq FROM rls_probe`,
    );
    await tenantDb.run(ctxA, (tx) => tx.$executeRaw`UPDATE rls_probe SET note = 'a2'`);
    const afterUpdate = await tenantDb.run(
      ctxA,
      (tx) => tx.$queryRaw<{ version: number; sync_seq: bigint }[]>`SELECT version, sync_seq FROM rls_probe`,
    );
    expect(before).toHaveLength(1);
    expect(afterUpdate[0]?.version).toBe((before[0]?.version ?? 0) + 1);
    expect(BigInt(afterUpdate[0]?.sync_seq ?? 0n) > BigInt(before[0]?.sync_seq ?? 0n)).toBe(true);
  });

  it('refuses UPDATE and DELETE on append-only tables with APPEND_ONLY', async () => {
    await app.$executeRaw`INSERT INTO append_probe (note) VALUES ('ledger line')`;
    await expect(app.$executeRaw`UPDATE append_probe SET note = 'changed'`).rejects.toThrow(/APPEND_ONLY/);
    await expect(app.$executeRaw`DELETE FROM append_probe`).rejects.toThrow(/APPEND_ONLY/);
  });
});
