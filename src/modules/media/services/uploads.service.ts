import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { STORAGE_PORT, type StoragePort } from '../../../infrastructure/storage';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  assertAnnounced,
  assertContent,
  CHUNK_BYTES,
  chunkLength,
  isImage,
  missingChunks,
  notAllowed,
} from '../domain/media-file';
import {
  type ChunkResponse,
  type CompletedUploadResponse,
  type StartUploadDto,
  type UploadResponse,
} from '../dto/media.dto';
import { MediaRepository, type UploadRow } from '../repositories/media.repository';
import { processImage } from './image-processor';
import { MediaDirectoryService } from './media-directory.service';

/** BackgroundJobsAndIntegrations: `cleanup` removes uploads abandoned for longer than this. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const chunkKey = (uploadId: string, index: number): string => `uploads/${uploadId}/${index}`;
export const allChunks = (u: Pick<UploadRow, 'id' | 'totalChunks'>): string[] =>
  Array.from({ length: u.totalChunks }, (_, i) => chunkKey(u.id, i));

const uploadView = (u: UploadRow): UploadResponse => ({
  uploadId: u.id,
  mediaId: u.media.id,
  status: u.media.status,
  chunkSize: u.chunkSize,
  totalChunks: u.totalChunks,
  uploadedChunks: u.received,
});

/**
 * Resumable upload (FR-SYN-06, APIEndpoint §27). Files are read and written outside the transactions, so
 * a slow disk or a large photo never holds a database connection.
 */
@Injectable()
export class UploadsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly media: MediaRepository,
    private readonly directory: MediaDirectoryService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Starts an upload, or continues the one of this id: the answer names the chunks already here. */
  async start(ctx: RequestContext, tenantId: string, dto: StartUploadDto): Promise<UploadResponse> {
    const owner = this.directory.owner(dto.purpose);
    if (!owner) throw new DomainError('VALIDATION_FAILED', [{ field: 'purpose', issue: 'notSupportedYet' }]);
    if (!ctx.capabilities.has(owner.uploadCapability)) {
      throw new DomainError('FORBIDDEN_ROLE', [{ issue: 'capability', capability: owner.uploadCapability }]);
    }
    const { mimeType: mime, sizeBytes, purpose } = dto;
    assertAnnounced(mime, sizeBytes);
    const id = dto.id.toLowerCase();
    const wanted = { purpose, mime, sizeBytes, sha256: dto.sha256.toLowerCase(), uploadedBy: ctx.userId };

    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.media.upload(tx, tenantId, { mediaId: id });
        if (existing) {
          const { media } = existing;
          const stored = {
            purpose: media.purpose,
            mime: media.mime,
            sizeBytes: media.sizeBytes,
            sha256: media.sha256,
            uploadedBy: media.uploadedBy,
          };
          if (!sameContent(stored, wanted)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          // Else the cleanup deleted it just now, and it starts anew.
          if (await this.media.keepUntil(tx, existing.id, this.expiry())) return uploadView(existing);
        }
        const upload = {
          id: uuid7(this.clock.now().getTime()),
          chunkSize: CHUNK_BYTES,
          totalChunks: Math.ceil(sizeBytes / CHUNK_BYTES),
        };
        await this.media.create(tx, tenantId, { id, ...wanted }, { ...upload, expiresAt: this.expiry() });
        const created = await this.media.upload(tx, tenantId, { id: upload.id });
        if (!created) throw new DomainError('NOT_FOUND');
        return uploadView(created);
      }),
    );
  }

  /** Stores one chunk. Order does not matter, and sending one again is safe. */
  async putChunk(
    ctx: RequestContext,
    tenantId: string,
    uploadId: string,
    index: number,
    body: Buffer,
  ): Promise<ChunkResponse> {
    const upload = await this.own(ctx, tenantId, uploadId);
    if (index >= upload.totalChunks) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'index', issue: 'max', limit: upload.totalChunks - 1 },
      ]);
    }
    if (upload.media.status === 'REJECTED') throw notAllowed('rejected');
    if (upload.media.status === 'READY') return { uploadedChunks: upload.received };
    const expected = chunkLength(upload.media.sizeBytes, upload.chunkSize, index);
    if (body.length !== expected) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'body', issue: 'length', expected, received: body.length },
      ]);
    }
    await this.storage.put('media', chunkKey(uploadId, index), body);
    const uploadedChunks = await this.db.run(toDbContext(ctx), (tx) =>
      this.media.markReceived(tx, uploadId, index, this.expiry()),
    );
    return { uploadedChunks };
  }

  /** Puts the file together, checks it and stores it. Repeating it returns the same file. */
  async complete(ctx: RequestContext, tenantId: string, uploadId: string): Promise<CompletedUploadResponse> {
    const upload = await this.own(ctx, tenantId, uploadId);
    const { media } = upload;
    const done: CompletedUploadResponse = { mediaId: media.id };
    if (media.status === 'READY') return done;
    if (media.status === 'REJECTED') throw notAllowed('rejected');

    const file = await this.assemble(ctx, tenantId, upload);
    if (file === null) return done;

    let result: { readonly body: Buffer; readonly thumb: Buffer | null };
    try {
      assertContent(file, media.mime);
      if (isImage(media.mime)) {
        // The place and time of a loss are evidence (SyncProtocol §9).
        const image = await processImage(file, media.mime, { keepExif: media.purpose === 'LOSS' });
        result = { body: image.image, thumb: image.thumb };
      } else {
        result = { body: file, thumb: null };
      }
    } catch (error) {
      if (error instanceof DomainError && error.code === 'MEDIA_TYPE_NOT_ALLOWED') {
        await this.db.run(toDbContext(ctx), (tx) =>
          this.media.finish(tx, tenantId, media.id, { status: 'REJECTED' }),
        );
        await this.storage.delete('media', allChunks(upload));
      }
      throw error;
    }

    const [year, month] = this.clock.now().toISOString().split('-');
    const storageKey = `tenant/${tenantId}/${year}/${month}/${randomUUID()}`;
    const thumbKey = result.thumb && `${storageKey}-thumb`;
    const written = [storageKey, ...(thumbKey ? [thumbKey] : [])];
    let first = false;
    try {
      await this.storage.put('media', storageKey, result.body);
      if (thumbKey && result.thumb) await this.storage.put('media', thumbKey, result.thumb);
      first = await this.db.run(toDbContext(ctx), (tx) =>
        this.media.finish(tx, tenantId, media.id, { status: 'READY', storageKey, thumbKey }),
      );
    } finally {
      // Failed, or a parallel request stored the file first: nothing points at these.
      if (!first) await this.storage.delete('media', written);
    }
    await this.storage.delete('media', allChunks(upload));
    return done;
  }

  /** The whole file with the right hash; null when a parallel request completed the upload meanwhile. */
  private async assemble(ctx: RequestContext, tenantId: string, upload: UploadRow): Promise<Buffer | null> {
    const chunks = await Promise.all(
      Array.from({ length: upload.totalChunks }, (_, i) =>
        upload.received.includes(i)
          ? this.storage.get('media', chunkKey(upload.id, i))
          : Promise.resolve(null),
      ),
    );
    const present = chunks.filter((c) => c !== null);
    if (present.length < chunks.length) {
      const now = await this.own(ctx, tenantId, upload.id);
      if (now.media.status === 'READY') return null;
      const received = [...chunks.keys()].filter((i) => chunks[i] !== null);
      // Marked but not on the disk any more: ask for it again.
      if (received.length < upload.received.length) await this.forget(ctx, upload.id, received);
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'chunks', issue: 'missing', missing: missingChunks(upload.totalChunks, received) },
      ]);
    }
    const file = Buffer.concat(present);
    if (createHash('sha256').update(file).digest('hex') !== upload.media.sha256) {
      // Which chunk is wrong is unknown, so all are sent again.
      await this.forget(ctx, upload.id, []);
      throw new DomainError('VALIDATION_FAILED', [{ field: 'sha256', issue: 'mismatch' }]);
    }
    return file;
  }

  private async forget(ctx: RequestContext, uploadId: string, received: readonly number[]): Promise<void> {
    await this.db.run(toDbContext(ctx), (tx) => this.media.setReceived(tx, uploadId, received));
  }

  /** Only who started an upload may go on with it. Doing so keeps the cleanup away from it. */
  private async own(ctx: RequestContext, tenantId: string, uploadId: string): Promise<UploadRow> {
    return this.db.run(toDbContext(ctx), async (tx) => {
      const upload = await this.media.upload(tx, tenantId, { id: uploadId });
      if (!upload || upload.media.uploadedBy !== ctx.userId) throw new DomainError('NOT_FOUND');
      if (upload.media.status === 'UPLOADING' && !(await this.media.keepUntil(tx, uploadId, this.expiry()))) {
        throw new DomainError('NOT_FOUND');
      }
      return upload;
    });
  }

  private expiry(): Date {
    return new Date(this.clock.now().getTime() + KEEP_MS);
  }
}
