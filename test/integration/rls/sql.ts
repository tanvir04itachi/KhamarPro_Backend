import { type TxClient } from '../../../src/infrastructure/prisma/tenant-prisma.service';

/** Anything that can run raw SQL: a transaction client or a PrismaClient. */
export type Queryable = Pick<TxClient, '$queryRawUnsafe'>;

export const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** Tables without an `id`, by the column that finds the row of a test. */
const KEY_COLUMNS: Readonly<Record<string, string>> = {
  allocation_rule: 'tenant_id',
  batch_closing_cost: 'batch_id',
  batch_kpi: 'batch_id',
  daily_record: 'batch_id',
  dealer_profile: 'tenant_id',
  stock_balance: 'item_id',
  sync_op_log: 'op_id',
};
export const keyColumn = (table: string): string => KEY_COLUMNS[table] ?? 'id';

/**
 * INSERT … RETURNING its key with every value cast to its column type. Raw-query parameters reach Postgres
 * as text, which uuid, enum, jsonb and timestamptz columns refuse without a cast.
 */
export async function insertRow(
  db: Queryable,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string> {
  const types = await db.$queryRawUnsafe<{ name: string; type: string }[]>(
    `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type
     FROM pg_attribute a
     WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
    ident(table),
  );
  const typeOf = new Map(types.map((t) => [t.name, t.type]));
  const columns = Object.keys(values);
  const placeholders = columns.map((c, i) => {
    const type = typeOf.get(c);
    if (type === undefined) throw new Error(`${table}.${c} does not exist`);
    return `$${i + 1}::${type}`;
  });
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(
    `INSERT INTO ${ident(table)} (${columns.map(ident).join(', ')}) VALUES (${placeholders.join(', ')})
     RETURNING ${ident(keyColumn(table))}::text AS id`,
    ...columns.map((c) => {
      const v = values[c];
      if (v instanceof Date) return v.toISOString();
      // uuid[] and other array columns: a Postgres array literal of plain values.
      if (Array.isArray(v) && typeOf.get(c)?.endsWith('[]')) return `{${v.map(String).join(',')}}`;
      if (v !== null && typeof v === 'object') return JSON.stringify(v);
      return v;
    }),
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error(`insert into ${table} returned no id`);
  return id;
}
