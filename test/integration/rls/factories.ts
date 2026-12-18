/**
 * Minimal valid rows for the RLS test generator (TestingStrategy §6). Every table with a tenant_id
 * column needs an entry here; a table without one fails `generated.int-spec.ts`, which forces its
 * author to add it.
 *
 * Each factory returns the column values for one row owned by `tenantId`. Columns with database
 * defaults (id, version, sync_seq, timestamps) can be left out. Rows a table depends on (for example a
 * farm for a unit) are created by the factory through `ctx.insert` first.
 */
export interface RlsFactoryContext {
  readonly tenantId: string;
  /** Inserts a row into another table (with the same tenant context) and returns its id. */
  insert(table: string, values: Readonly<Record<string, unknown>>): Promise<string>;
}

export type RlsRowFactory = (ctx: RlsFactoryContext) => Promise<Readonly<Record<string, unknown>>>;

/** Table name → factory. Empty until B08 adds the first tenant-owned tables (tenant, app_user …). */
export const RLS_FACTORIES: Readonly<Record<string, RlsRowFactory>> = {};

/**
 * Platform tables that carry a tenant_id but are deliberately not tenant-isolated, with the reason.
 * Keep this list short; every entry needs a review.
 */
export const RLS_EXEMPT_TABLES: Readonly<Record<string, string>> = {};
