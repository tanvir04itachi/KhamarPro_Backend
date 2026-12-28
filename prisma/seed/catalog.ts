import { type Prisma, type PrismaClient } from '@prisma/client';

import alertRuleDefaults from './catalog/alert-rule-defaults.json';
import breeds from './catalog/breeds.json';
import mortalityCauses from './catalog/mortality-causes.json';
import products from './catalog/products.json';
import species from './catalog/species.json';
import symptoms from './catalog/symptoms.json';
import broiler from './catalog/templates.broiler.json';
import sonali from './catalog/templates.sonali.json';
import unitConversions from './catalog/unit-conversions.json';

const templates = [broiler, sonali];

interface SeedTable {
  readonly table: string;
  readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>>;
  /** Existing rows that an expert has taken over are left alone. */
  readonly onlyWhile?: string;
}

const TABLES: readonly SeedTable[] = [
  { table: 'species', rows: species },
  { table: 'breed', rows: breeds },
  { table: 'batch_template', rows: templates.map((t) => t.template) },
  { table: 'batch_template_version', rows: templates.map((t) => t.version), onlyWhile: `t.status = 'DRAFT'` },
  { table: 'symptom', rows: symptoms },
  { table: 'mortality_cause', rows: mortalityCauses },
  { table: 'product', rows: products, onlyWhile: 'NOT t.withdrawal_verified' },
  { table: 'unit_conversion', rows: unitConversions },
  { table: 'alert_rule_default', rows: alertRuleDefaults },
];

/** Inserts the rows, or updates those that differ. Table and column names come from this folder only. */
async function upsert(tx: Prisma.TransactionClient, { table, rows, onlyWhile }: SeedTable): Promise<number> {
  const columns = Object.keys(rows[0] ?? {});
  const list = (prefix = ''): string => columns.map((c) => `${prefix}"${c}"`).join(', ');
  return tx.$executeRawUnsafe(
    `INSERT INTO "${table}" AS t (${list()})
     SELECT ${list()} FROM jsonb_populate_recordset(NULL::"${table}", $1::jsonb)
     ON CONFLICT (id) DO UPDATE
       SET ${columns.map((c) => `"${c}" = excluded."${c}"`).join(', ')}, updated_at = now()
     WHERE (${list('t.')}) IS DISTINCT FROM (${list('excluded.')}) ${onlyWhile ? `AND ${onlyWhile}` : ''}`,
    JSON.stringify(rows),
  );
}

/**
 * Seeds the catalog with the placeholder data in ./catalog. Safe to run again: unchanged rows are not
 * written, so catalog_version moves only when something changed. Runs as SUPER_ADMIN for the catalog
 * write policies. Returns the number of rows written.
 */
export async function seedCatalog(prisma: PrismaClient): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.role', 'SUPER_ADMIN', true)`;
    let written = 0;
    for (const table of TABLES) written += await upsert(tx, table);
    // Drafts are offered to farms only by this local seed; a version chosen by an admin stays.
    for (const { template, version } of templates) {
      written += await tx.$executeRaw`
        UPDATE batch_template SET active_version = ${version.version}, updated_at = now()
        WHERE id = ${template.id}::uuid AND active_version IS NULL`;
    }
    return written;
  });
}
