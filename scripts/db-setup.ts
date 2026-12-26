/**
 * `npm run db:setup` (EnvironmentAndDeployment §1.2): one-time setup of the native PostgreSQL on the
 * developer's machine. Connects as the superuser in DATABASE_ADMIN_URL and creates, if missing:
 *   khamar_owner  owns the database and runs migrations (CREATEROLE, CREATEDB for prisma's shadow DB)
 *   khamar_app    the role the app connects as (NOBYPASSRLS)
 *   the database named in DATABASE_URL, its extensions, and public schema ownership.
 * Passwords come from DATABASE_MIGRATION_URL and DATABASE_URL. Safe to run again. Local hosts only.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

const root = join(__dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const EXTENSIONS = ['pgcrypto', 'citext', 'pg_trgm', 'btree_gist'];

function fail(message: string): never {
  process.stderr.write(`db:setup refused: ${message}\n`);
  process.exit(1);
}

function localUrl(name: string): URL {
  const raw = process.env[name];
  if (!raw) fail(`${name} is not set (see .env.example)`);
  const url = new URL(raw);
  if (!LOCAL_HOSTS.includes(url.hostname)) fail(`${name} host ${url.hostname} is not local`);
  return url;
}

/** Quotes a SQL literal; the values come from the developer's own .env. */
const literal = (v: string): string => `'${v.replace(/'/g, "''")}'`;
const ident = (v: string): string => `"${v.replace(/"/g, '""')}"`;

async function main(): Promise<void> {
  const admin = localUrl('DATABASE_ADMIN_URL');
  const app = localUrl('DATABASE_URL');
  const owner = localUrl('DATABASE_MIGRATION_URL');
  const database = decodeURIComponent(app.pathname.slice(1));
  if (!database) fail('DATABASE_URL has no database name');

  const roles = [
    {
      name: decodeURIComponent(owner.username),
      password: decodeURIComponent(owner.password),
      attrs: 'LOGIN CREATEROLE CREATEDB',
    },
    {
      name: decodeURIComponent(app.username),
      password: decodeURIComponent(app.password),
      attrs: 'LOGIN NOBYPASSRLS',
    },
  ];
  const ownerRole = roles[0]!.name;

  const server = new PrismaClient({ datasourceUrl: admin.toString() });
  try {
    for (const role of roles) {
      const found = await server.$queryRawUnsafe<unknown[]>(
        `SELECT 1 FROM pg_roles WHERE rolname = ${literal(role.name)}`,
      );
      const verb = found.length > 0 ? 'ALTER' : 'CREATE';
      await server.$executeRawUnsafe(
        `${verb} ROLE ${ident(role.name)} ${role.attrs} PASSWORD ${literal(role.password)}`,
      );
      process.stdout.write(`role ${role.name}: ${verb === 'CREATE' ? 'created' : 'updated'}\n`);
    }
    const db = await server.$queryRawUnsafe<unknown[]>(
      `SELECT 1 FROM pg_database WHERE datname = ${literal(database)}`,
    );
    if (db.length === 0) {
      await server.$executeRawUnsafe(`CREATE DATABASE ${ident(database)} OWNER ${ident(ownerRole)}`);
      process.stdout.write(`database ${database}: created\n`);
    } else {
      process.stdout.write(`database ${database}: exists\n`);
    }
  } finally {
    await server.$disconnect();
  }

  const inDb = new URL(admin.toString());
  inDb.pathname = `/${database}`;
  const target = new PrismaClient({ datasourceUrl: inDb.toString() });
  try {
    for (const ext of EXTENSIONS) await target.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS ${ext}`);
    await target.$executeRawUnsafe(`ALTER SCHEMA public OWNER TO ${ident(ownerRole)}`);
  } finally {
    await target.$disconnect();
  }
  process.stdout.write('db:setup done. Next: npm run db:migrate\n');
}

main().catch((error: unknown) => {
  process.stderr.write(`db:setup failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
