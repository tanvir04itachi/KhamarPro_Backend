import { randomBytes } from 'node:crypto';
import { connect, createServer, type Server, type Socket } from 'node:net';

import { Redis } from 'ioredis';

import './test-database'; // reads .env

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

/** Database 15 of the local Memurai (TestingStrategy §5), away from the jobs of `npm run start:dev`. */
export function testRedisUrl(port?: number): string {
  const url = new URL(process.env['REDIS_URL'] ?? 'redis://localhost:6379/0');
  if (!LOCAL_HOSTS.includes(url.hostname)) throw new Error('REDIS_URL must point at a local server');
  if (port) url.port = String(port);
  url.hostname = '127.0.0.1';
  url.pathname = '/15';
  return url.toString();
}

/** Every suite has its own keys, so suites may run side by side. */
export const testPrefix = (): string => `test-${randomBytes(6).toString('hex')}`;

export async function deleteKeys(prefix: string): Promise<void> {
  const redis = new Redis(testRedisUrl());
  try {
    const keys = await redis.keys(`${prefix}:*`);
    if (keys.length > 0) await redis.del(...keys);
  } finally {
    redis.disconnect();
  }
}

/** Stands between a client and Memurai, so a test can take Redis away without stopping the service. */
export class RedisProxy {
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  port = 0;
  /** Accepted so far. */
  connections = 0;

  get open(): number {
    return this.sockets.size;
  }

  async up(): Promise<void> {
    const target = new URL(testRedisUrl());
    const server = createServer((client) => {
      this.connections += 1;
      const redis = connect(Number(target.port || 6379), target.hostname);
      for (const [from, to] of [
        [client, redis],
        [redis, client],
      ] as const) {
        this.sockets.add(from);
        from.on('error', () => to.destroy());
        from.on('close', () => {
          this.sockets.delete(from);
          to.destroy();
        });
        from.pipe(to);
      }
    });
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(this.port, '127.0.0.1', done);
    });
    this.port = (server.address() as { port: number }).port;
    this.server = server;
  }

  async down(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    const closed = new Promise((done) => server.close(done));
    for (const s of this.sockets) s.destroy();
    await closed;
  }
}
