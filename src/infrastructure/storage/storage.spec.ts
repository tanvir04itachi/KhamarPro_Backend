import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type AppConfig } from '../../config/configuration';
import { FixedClock } from '../../shared/time/clock';
import { LocalStorage, type SignedFile } from './local.storage';
import { createStorage } from './storage.module';

describe('LocalStorage', () => {
  const clock = new FixedClock('2026-12-29T06:00:00Z');
  let root: string;
  let storage: LocalStorage;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'khamarpro-storage-'));
    storage = new LocalStorage(root, { media: 'media', exports: 'exports' }, clock);
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  const signed = async (key: string): Promise<SignedFile> => {
    const url = await storage.signedUrl('media', key, { ttlSec: 300, contentType: 'image/jpeg' });
    return Object.fromEntries(new URL(url, 'http://x').searchParams) as unknown as SignedFile;
  };

  it('writes, replaces, reads and deletes, and leaves no partial files', async () => {
    await storage.put('media', 'a/b/1', Buffer.from('one'));
    await storage.put('media', 'a/b/1', Buffer.from('two'));
    expect((await storage.get('media', 'a/b/1'))?.toString()).toBe('two');
    expect(await storage.get('exports', 'a/b/1')).toBeNull();
    expect(await readdir(join(root, 'media/a/b'))).toEqual(['1']);
    await storage.delete('media', ['a/b/1', 'a/b/none']);
    expect(await storage.get('media', 'a/b/1')).toBeNull();
  });

  it.each(['../x', 'a/../../x', '/etc/x', 'a\\b', 'C:/x', '', 'a//b'])('refuses the key %j', async (key) => {
    await expect(storage.put('media', key, Buffer.from('x'))).rejects.toThrow('Invalid storage key');
  });

  it('opens a signed link until it expires', async () => {
    const file = await signed('a/1');
    expect(storage.open(file)).toBe(join(root, 'media', 'a', '1'));
    clock.advance(299_000);
    expect(storage.open(file)).toBeTruthy();
    clock.advance(1_000);
    expect(() => storage.open(file)).toThrow('NOT_FOUND');
  });

  it.each([
    { key: 'a/2' },
    { bucket: 'exports' },
    { type: 'text/html' },
    { exp: '99999999999' },
    { sig: '' },
    { sig: 'x'.repeat(43) },
  ])('refuses a link changed to %j', async (change) => {
    const file = await signed('a/1');
    expect(() => storage.open({ ...file, ...change })).toThrow('NOT_FOUND');
  });

  it('says that S3 comes with hosting', () => {
    expect(() => createStorage({ STORAGE_DRIVER: 's3' } as AppConfig['env'], clock)).toThrow(/hosting/);
  });
});
