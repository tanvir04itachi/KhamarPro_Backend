import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { startTestDatabase, type TestDatabase } from '../../helpers/test-database';
import { RLS_EXEMPT_TABLES, RLS_FACTORIES, type RlsFactoryContext } from './factories';
import { ident, insertRow, keyColumn } from './sql';

/**
 * RLS test generator (TestingStrategy §6). For every table in `public` with a tenant_id column:
 *   1. RLS is enabled and forced, and a policy exists in pg_policies;
 *   2. a row inserted as tenant A is invisible to tenant B, and B's UPDATE/DELETE affect 0 rows;
 *   3. a table without a factory in ./factories.ts fails the run.
 * Connects as khamar_app, the role production uses. The tenant rows A and B (which every tenant_id
 * points to) and platform rows the factories need are written through the superuser connection (outside RLS).
 */
const TENANT_A = '01900000-0000-7000-8000-0000000000a1';
const TENANT_B = '01900000-0000-7000-8000-0000000000b1';

describe('RLS generator', () => {
  let db: TestDatabase;
  let owner: PrismaClient;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let tables: string[] = [];

  beforeAll(async () => {
    db = await startTestDatabase();
    owner = new PrismaClient({ datasourceUrl: db.adminUrl });
    app = new PrismaClient({ datasourceUrl: db.appUrl });
    for (const [id, name] of [
      [TENANT_A, 'Tenant A'],
      [TENANT_B, 'Tenant B'],
    ] as const) {
      await insertRow(owner, 'tenant', { id, type: 'FARM', name });
    }
    tenantDb = new TenantPrismaService(app as PrismaService);
    const rows = await app.$queryRaw<{ table_name: string }[]>`
      SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_name`;
    tables = rows.map((r) => r.table_name).filter((t) => !(t in RLS_EXEMPT_TABLES));
  });

  afterAll(async () => {
    await app?.$disconnect();
    await owner?.$disconnect();
    await db?.stop();
  });

  it('has a factory for every tenant-owned table', () => {
    expect(tables.filter((t) => !(t in RLS_FACTORIES))).toEqual([]);
  });

  it('forces RLS and has a policy on every tenant-owned table', async () => {
    const rows = await app.$queryRaw<
      { relname: string; enabled: boolean; forced: boolean; policies: bigint }[]
    >`
      SELECT c.relname, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`;
    const byName = new Map(rows.map((r) => [r.relname, r]));
    const failures = tables.filter((t) => {
      const r = byName.get(t);
      return !r || !r.enabled || !r.forced || Number(r.policies) === 0;
    });
    expect(failures).toEqual([]);
  });

  it('hides tenant A rows from tenant B for every table', async () => {
    const leaks: string[] = [];
    for (const table of tables) {
      const factory = RLS_FACTORIES[table];
      if (!factory) continue; // reported by the first test
      const ctxA = { tenantId: TENANT_A, userId: null, role: 'OWNER' };
      const ctxB = { tenantId: TENANT_B, userId: null, role: 'OWNER' };

      const id = await tenantDb.run(ctxA, async (tx) => {
        const ctx: RlsFactoryContext = {
          tenantId: TENANT_A,
          insert: (t, v) => insertRow(tx, t, v),
          insertPlatform: (t, v) => insertRow(owner, t, v),
        };
        return insertRow(tx, table, { tenant_id: TENANT_A, ...(await factory(ctx)) });
      });

      await tenantDb.run(ctxB, async (tx) => {
        const seen = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `SELECT count(*) AS n FROM ${ident(table)} WHERE ${ident(keyColumn(table))} = $1::uuid`,
          id,
        );
        if (Number(seen[0]?.n) !== 0) leaks.push(`${table}: SELECT`);
        const updated = await tx.$executeRawUnsafe(
          `UPDATE ${ident(table)} SET tenant_id = tenant_id WHERE ${ident(keyColumn(table))} = $1::uuid`,
          id,
        );
        if (updated !== 0) leaks.push(`${table}: UPDATE`);
        // Append-only tables refuse DELETE for everyone; that is not a leak.
        const deleted = await tx
          .$executeRawUnsafe(`DELETE FROM ${ident(table)} WHERE ${ident(keyColumn(table))} = $1::uuid`, id)
          .catch(() => 0);
        if (deleted !== 0) leaks.push(`${table}: DELETE`);
      });
    }
    expect(leaks).toEqual([]);
  });
});
