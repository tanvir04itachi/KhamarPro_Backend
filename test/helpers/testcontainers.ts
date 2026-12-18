import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

/** Same major version as the Supabase project and docker-compose (EnvironmentAndDeployment §1.3). */
export const POSTGRES_IMAGE = 'postgres:17-alpine';
const APP_PASSWORD = 'khamar_app_test';

export interface TestDatabase {
  readonly container: StartedPostgreSqlContainer;
  /** Owner (migrations, DDL in tests). Testcontainers makes it a superuser; tests never use it for RLS. */
  readonly ownerUrl: string;
  /** khamar_app: LOGIN NOBYPASSRLS, the role production uses (TestingStrategy §5). */
  readonly appUrl: string;
  stop(): Promise<void>;
}

function withCredentials(uri: string, user: string, password: string): string {
  const url = new URL(uri);
  url.username = user;
  url.password = password;
  return url.toString();
}

/**
 * Starts Postgres, applies every migration with `prisma migrate deploy` as the owner, gives khamar_app a
 * password and returns both URLs. Needs Docker (CI provides it).
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('khamarpro')
    .withUsername('khamar_owner')
    .withPassword('khamar_owner')
    .start();
  const ownerUrl = container.getConnectionUri();

  const prismaCli = join(__dirname, '../../node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: join(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: ownerUrl, DATABASE_MIGRATION_URL: ownerUrl },
    stdio: 'pipe',
  });

  const owner = new PrismaClient({ datasourceUrl: ownerUrl });
  try {
    await owner.$executeRawUnsafe(`ALTER ROLE khamar_app PASSWORD '${APP_PASSWORD}'`);
  } finally {
    await owner.$disconnect();
  }

  return {
    container,
    ownerUrl,
    appUrl: withCredentials(ownerUrl, 'khamar_app', APP_PASSWORD),
    stop: async () => {
      await container.stop();
    },
  };
}
