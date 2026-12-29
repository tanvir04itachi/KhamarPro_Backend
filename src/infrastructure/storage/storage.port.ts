/** Folders locally, private buckets on S3 (STORAGE_BUCKET_MEDIA, STORAGE_BUCKET_EXPORTS). */
export type Bucket = 'media' | 'exports';

export interface SignedUrlOptions {
  readonly ttlSec: number;
  readonly contentType: string;
}

/** Private file storage. Keys are made by the server, never from a name the user gave. */
export interface StoragePort {
  /** Writes the whole object or nothing; an existing one is replaced. */
  put(bucket: Bucket, key: string, body: Buffer): Promise<void>;
  /** Null when there is no such object. */
  get(bucket: Bucket, key: string): Promise<Buffer | null>;
  /** Deletes what exists of these; the rest is ignored. */
  delete(bucket: Bucket, keys: readonly string[]): Promise<void>;
  /** A short-lived link that needs no login. The caller checks the access first. */
  signedUrl(bucket: Bucket, key: string, options: SignedUrlOptions): Promise<string>;
}

export const STORAGE_PORT = Symbol('STORAGE_PORT');
