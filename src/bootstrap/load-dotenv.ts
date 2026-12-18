import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Local convenience: reads ./.env when it exists and NODE_ENV is not production. Variables already set
 * in the real environment always win (process.loadEnvFile never overwrites). Hosted servers set every
 * variable in the platform, so this is a no-op there.
 */
export function loadDotEnvForLocal(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): boolean {
  if (env.NODE_ENV === 'production') return false;
  const file = resolve(cwd, '.env');
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}
