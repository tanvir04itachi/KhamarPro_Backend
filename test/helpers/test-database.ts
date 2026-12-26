import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

/**
 * Integration tests run against the developer's native PostgreSQL (no Docker; TestingStrategy §5).
 * Each suite gets a fresh, uniquely named database that is dropped afterwards, so tests never touch
 * the development data. Needs `npm run db:setup` once and DATABASE_ADMIN_URL (a superuser) in .env.
 */
const root = join(__dirname, '../..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

export interface TestDatabase {
  readonly name: string;
  /**
   * khamar_owner on the test database: owns the migrated tables. Use it for DDL in tests, so new
   * tables get the default grants to khamar_app exactly like migrations do.
   */
  readonly ownerUrl: string;
  /**
   * Superuser on the test database, for fixtures: FORCE ROW LEVEL SECURITY also binds the table owner,
   * so only a superuser can insert rows for any tenant. Never used to test RLS.
   */
  readonly adminUrl: string;
  /** khamar_app: LOGIN NOBYPASSRLS, the role the app uses (TestingStrategy §5). */
  readonly appUrl: string;
  stop(): Promise<void>;
}

function required(name: string): URL {
  const raw = process.env[name];
  if (!raw) {
    throw new Error(
      `${name} is not set. Integration tests use the local PostgreSQL: set it in .env and run npm run db:setup once.`,
    );
  }
  const url = new URL(raw);
  if (!LOCAL_HOSTS.includes(url.hostname)) throw new Error(`${name} must point at a local server`);
  return url;
}

function onDatabase(base: URL, database: string, user?: { name: string; password: string }): string {
  const url = new URL(base.toString());
  url.pathname = `/${database}`;
  url.search = '';
  if (user) {
    url.username = encodeURIComponent(user.name);
    url.password = encodeURIComponent(user.password);
  }
  return url.toString();
}

/** Creates a fresh database owned by khamar_owner, applies every migration as that owner, returns both URLs. */
export async function startTestDatabase(): Promise<TestDatabase> {
  const admin = required('DATABASE_ADMIN_URL');
  const owner = required('DATABASE_MIGRATION_URL');
  const app = required('DATABASE_URL');
  const ownerRole = decodeURIComponent(owner.username);
  const name = `khamarpro_test_${process.pid}_${randomBytes(4).toString('hex')}`;

  const server = new PrismaClient({ datasourceUrl: admin.toString() });
  try {
    await server.$executeRawUnsafe(`CREATE DATABASE "${name}" OWNER "${ownerRole}"`);
  } finally {
    await server.$disconnect();
  }

  const migrationUrl = onDatabase(owner, name);
  const prismaCli = join(root, 'node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: migrationUrl, DATABASE_MIGRATION_URL: migrationUrl },
    stdio: 'pipe',
  });

  return {
    name,
    ownerUrl: migrationUrl,
    adminUrl: onDatabase(admin, name),
    appUrl: onDatabase(app, name),
    stop: async () => {
      const dropper = new PrismaClient({ datasourceUrl: admin.toString() });
      try {
        await dropper.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await dropper.$disconnect();
      }
    },
  };
}
