/**
 * `npm run db:reset` (EnvironmentAndDeployment §1.4): drop everything and re-apply migrations.
 * Local only: refuses unless APP_ENV=local and the migration URL points at localhost.
 * The seed step joins here when prisma/seed exists (catalog arrives with the first feature modules).
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

function fail(message: string): never {
  process.stderr.write(`db:reset refused: ${message}\n`);
  process.exit(1);
}

const appEnv = process.env['APP_ENV'];
const url = process.env['DATABASE_MIGRATION_URL'];
if (appEnv !== 'local') fail(`APP_ENV must be local (is ${appEnv ?? 'unset'})`);
if (!url) fail('DATABASE_MIGRATION_URL is not set');
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host)) fail(`database host ${host} is not local`);

const prisma = join(root, 'node_modules/prisma/build/index.js');
execFileSync(process.execPath, [prisma, 'migrate', 'reset', '--force', '--skip-seed'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});

if (existsSync(join(root, 'prisma/seed/index.ts'))) {
  execFileSync(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'prisma/seed/index.ts'], {
    cwd: root,
    stdio: 'inherit',
  });
}
process.stdout.write('db:reset done\n');
