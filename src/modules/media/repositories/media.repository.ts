import { Injectable } from '@nestjs/common';
import { type MediaPurpose, type MediaStatus, type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type MediaType } from '../domain/media-file';

export interface MediaRow {
  readonly id: string;
  readonly purpose: MediaPurpose;
  readonly mime: MediaType;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly storageKey: string | null;
  readonly thumbKey: string | null;
  readonly status: MediaStatus;
  readonly uploadedBy: string;
}

export interface UploadRow {
  readonly id: string;
  readonly chunkSize: number;
  readonly totalChunks: number;
  readonly received: readonly number[];
  readonly media: MediaRow;
}

type NewMedia = Pick<MediaRow, 'id' | 'purpose' | 'mime' | 'sizeBytes' | 'sha256' | 'uploadedBy'>;

const MEDIA = {
  id: true,
  purpose: true,
  mime: true,
  sizeBytes: true,
  sha256: true,
  storageKey: true,
  thumbKey: true,
  status: true,
  uploadedBy: true,
} satisfies Prisma.MediaSelect;

const UPLOAD = {
  id: true,
  chunkSize: true,
  totalChunks: true,
  received: true,
  media: { select: MEDIA },
} satisfies Prisma.MediaUploadSelect;

// Written only by this repository, from checked types.
const toMedia = (m: Prisma.MediaGetPayload<{ select: typeof MEDIA }>): MediaRow => ({
  ...m,
  mime: m.mime as MediaType,
});
const toUpload = (u: Prisma.MediaUploadGetPayload<{ select: typeof UPLOAD }>): UploadRow => ({
  ...u,
  received: [...u.received].sort((a, b) => a - b),
  media: toMedia(u.media),
});

/** Uploaded files and their chunks. Runs in the caller's RLS context. */
@Injectable()
export class MediaRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<MediaRow | null> {
    const m = await db.media.findFirst({ where: { tenantId, id }, select: MEDIA });
    return m && toMedia(m);
  }

  async findMany(db: TxClient, tenantId: string, ids: readonly string[]): Promise<MediaRow[]> {
    if (ids.length === 0) return [];
    const rows = await db.media.findMany({ where: { tenantId, id: { in: [...ids] } }, select: MEDIA });
    return rows.map(toMedia);
  }

  async upload(
    db: TxClient,
    tenantId: string,
    by: { readonly id: string } | { readonly mediaId: string },
  ): Promise<UploadRow | null> {
    const u = await db.mediaUpload.findFirst({ where: { tenantId, ...by }, select: UPLOAD });
    return u && toUpload(u);
  }

  async create(
    db: TxClient,
    tenantId: string,
    media: NewMedia,
    upload: Pick<UploadRow, 'id' | 'chunkSize' | 'totalChunks'> & { readonly expiresAt: Date },
  ): Promise<void> {
    await db.media.create({ data: { ...media, tenantId } });
    await db.mediaUpload.create({ data: { ...upload, tenantId, mediaId: media.id } });
  }

  /** False when `cleanup` has just deleted the upload. */
  async keepUntil(db: TxClient, uploadId: string, expiresAt: Date): Promise<boolean> {
    const { count } = await db.mediaUpload.updateMany({ where: { id: uploadId }, data: { expiresAt } });
    return count === 1;
  }

  /** Unfinished uploads nobody went on with, of every tenant. As SYSTEM. */
  async abandoned(db: TxClient, now: Date, limit: number): Promise<string[]> {
    const rows = await db.mediaUpload.findMany({
      where: { expiresAt: { lt: now }, media: { status: 'UPLOADING' } },
      select: { id: true },
      take: limit,
    });
    return rows.map((r) => r.id);
  }

  /**
   * Deletes an abandoned upload with its file entry; null when somebody went on with it meanwhile. As
   * SYSTEM, whose policies allow this for unfinished files only.
   */
  async deleteAbandoned(db: TxClient, uploadId: string, now: Date): Promise<{ totalChunks: number } | null> {
    const [upload] = await db.$queryRaw<{ mediaId: string; totalChunks: number }[]>`
      DELETE FROM media_upload u USING media m
       WHERE u.id = ${uploadId}::uuid AND u.expires_at < ${now} AND m.id = u.media_id AND m.status = 'UPLOADING'
      RETURNING u.media_id::text AS "mediaId", u.total_chunks AS "totalChunks"`;
    if (!upload) return null;
    await db.media.delete({ where: { id: upload.mediaId }, select: { id: true } });
    return { totalChunks: upload.totalChunks };
  }

  /** Adds a chunk in one statement, so that chunks sent side by side do not overwrite each other. */
  async markReceived(db: TxClient, uploadId: string, index: number, expiresAt: Date): Promise<number[]> {
    const rows = await db.$queryRaw<{ received: number[] }[]>`
      UPDATE media_upload
      SET received = CASE WHEN ${index}::int = ANY (received) THEN received
                          ELSE array_append(received, ${index}::int) END,
          expires_at = ${expiresAt}
      WHERE id = ${uploadId}::uuid
      RETURNING received`;
    return [...(rows[0]?.received ?? [])].sort((a, b) => a - b);
  }

  /** Forgets chunks that have to be sent again. */
  async setReceived(db: TxClient, uploadId: string, received: readonly number[]): Promise<void> {
    await db.mediaUpload.update({ where: { id: uploadId }, data: { received: [...received] } });
  }

  /** False when another request ended the upload first. */
  async finish(
    db: TxClient,
    tenantId: string,
    id: string,
    result:
      | { readonly status: 'READY'; readonly storageKey: string; readonly thumbKey: string | null }
      | { readonly status: 'REJECTED' },
  ): Promise<boolean> {
    const { count } = await db.media.updateMany({
      where: { tenantId, id, status: 'UPLOADING' },
      data: result,
    });
    return count === 1;
  }
}
