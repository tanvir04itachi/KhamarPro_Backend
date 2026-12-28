/**
 * `npm run db:seed` (EnvironmentAndDeployment §1.2): fills the catalog of the local database. The batch
 * templates are DRAFT placeholders that no expert has reviewed, so it refuses to run anywhere else.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

import { seedCatalog } from './catalog';

const root = join(__dirname, '../..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

function fail(message: string): never {
  process.stderr.write(`db:seed refused: ${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (process.env['APP_ENV'] !== 'local')
    fail(`APP_ENV must be local (is ${process.env['APP_ENV'] ?? 'unset'})`);
  if (!url) fail('DATABASE_URL is not set');
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) fail(`database host ${host} is not local`);

  const prisma = new PrismaClient({ datasourceUrl: url });
  try {
    process.stdout.write(`db:seed done: ${await seedCatalog(prisma)} catalog rows written\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`db:seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
