import { PrismaClient } from '@prisma/client';

import { type PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { TenantPrismaService, type TxClient } from '../../../src/infrastructure/prisma/tenant-prisma.service';
import { startTestDatabase, type TestDatabase } from '../../helpers/testcontainers';
import { RLS_EXEMPT_TABLES, RLS_FACTORIES, type RlsFactoryContext } from './factories';

/**
 * RLS test generator (TestingStrategy §6). For every table in `public` with a tenant_id column:
 *   1. RLS is enabled and forced, and a policy exists in pg_policies;
 *   2. a row inserted as tenant A is invisible to tenant B, and B's UPDATE/DELETE affect 0 rows;
 *   3. a table without a factory in ./factories.ts fails the run.
 * Connects as khamar_app, the role production uses.
 */
const TENANT_A = '01900000-0000-7000-8000-0000000000a1';
const TENANT_B = '01900000-0000-7000-8000-0000000000b1';

const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

async function insertRow(
  tx: TxClient,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string> {
  const columns = Object.keys(values);
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
    `INSERT INTO ${ident(table)} (${columns.map(ident).join(', ')}) VALUES (${placeholders}) RETURNING id::text AS id`,
    ...columns.map((c) => values[c]),
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error(`insert into ${table} returned no id`);
  return id;
}

describe('RLS generator', () => {
  let db: TestDatabase;
  let app: PrismaClient;
  let tenantDb: TenantPrismaService;
  let tables: string[] = [];

  beforeAll(async () => {
    db = await startTestDatabase();
    app = new PrismaClient({ datasourceUrl: db.appUrl });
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
        const ctx: RlsFactoryContext = { tenantId: TENANT_A, insert: (t, v) => insertRow(tx, t, v) };
        return insertRow(tx, table, { tenant_id: TENANT_A, ...(await factory(ctx)) });
      });

      await tenantDb.run(ctxB, async (tx) => {
        const seen = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `SELECT count(*) AS n FROM ${ident(table)} WHERE id = $1::uuid`,
          id,
        );
        if (Number(seen[0]?.n) !== 0) leaks.push(`${table}: SELECT`);
        const updated = await tx.$executeRawUnsafe(
          `UPDATE ${ident(table)} SET tenant_id = tenant_id WHERE id = $1::uuid`,
          id,
        );
        if (updated !== 0) leaks.push(`${table}: UPDATE`);
        // Append-only tables refuse DELETE for everyone; that is not a leak.
        const deleted = await tx
          .$executeRawUnsafe(`DELETE FROM ${ident(table)} WHERE id = $1::uuid`, id)
          .catch(() => 0);
        if (deleted !== 0) leaks.push(`${table}: DELETE`);
      });
    }
    expect(leaks).toEqual([]);
  });
});
