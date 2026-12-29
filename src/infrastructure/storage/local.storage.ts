import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { DomainError } from '../../shared/errors/domain-error';
import { type Clock } from '../../shared/time/clock';
import { type Bucket, type SignedUrlOptions, type StoragePort } from './storage.port';

/** Where StorageController serves the signed links. */
export const LOCAL_FILE_PATH = '/api/v1/storage/file';

export interface SignedFile {
  readonly bucket: string;
  readonly key: string;
  readonly type: string;
  readonly exp: string;
  readonly sig: string;
}

const KEY = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

/** The file does not exist. */
export const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';

/** STORAGE_DRIVER=local: files under STORAGE_LOCAL_DIR and HMAC-signed links served by the API. */
export class LocalStorage implements StoragePort {
  private readonly root: string;
  /** New at every start: links live for minutes, and one process makes and serves them. */
  private readonly secret = randomBytes(32);

  constructor(
    root: string,
    private readonly folders: Readonly<Record<Bucket, string>>,
    private readonly clock: Clock,
  ) {
    this.root = resolve(root);
  }

  async put(bucket: Bucket, key: string, body: Buffer): Promise<void> {
    const path = this.pathOf(bucket, key);
    await mkdir(dirname(path), { recursive: true });
    const partial = `${path}.${randomBytes(6).toString('hex')}.part`;
    try {
      await writeFile(partial, body);
      await rename(partial, path);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  }

  async get(bucket: Bucket, key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathOf(bucket, key));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async delete(bucket: Bucket, keys: readonly string[]): Promise<void> {
    await Promise.all(keys.map((key) => rm(this.pathOf(bucket, key), { force: true })));
  }

  /** Relative, so it works from a browser, an emulator and a phone on the Wi-Fi alike. */
  signedUrl(bucket: Bucket, key: string, options: SignedUrlOptions): Promise<string> {
    const exp = String(Math.floor(this.clock.now().getTime() / 1000) + options.ttlSec);
    const file = { bucket, key, type: options.contentType, exp };
    const query = new URLSearchParams({ ...file, sig: this.sign(file) });
    return Promise.resolve(`${LOCAL_FILE_PATH}?${query.toString()}`);
  }

  /** The path of the file a link names; 404 when the link is wrong or expired. */
  open(file: SignedFile): string {
    const expected = Buffer.from(this.sign(file));
    const given = Buffer.from(file.sig);
    const valid = expected.length === given.length && timingSafeEqual(expected, given);
    if (!valid || Number(file.exp) * 1000 <= this.clock.now().getTime()) throw new DomainError('NOT_FOUND');
    return this.pathOf(file.bucket as Bucket, file.key);
  }

  private sign(file: Omit<SignedFile, 'sig'>): string {
    const text = JSON.stringify([file.bucket, file.key, file.type, file.exp]);
    return createHmac('sha256', this.secret).update(text).digest('base64url');
  }

  private pathOf(bucket: Bucket, key: string): string {
    // Keys come from the server; this keeps a mistake inside the folder.
    if (!KEY.test(key)) throw new Error('Invalid storage key');
    return resolve(this.root, this.folders[bucket], key);
  }
}
