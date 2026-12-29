import sharp from 'sharp';

import { DomainError } from '../../../shared/errors/domain-error';
import {
  assertAnnounced,
  assertContent,
  CHUNK_BYTES,
  chunkLength,
  type MediaType,
  missingChunks,
  sniff,
} from '../domain/media-file';
import { mp4Seconds } from '../domain/mp4';
import { processImage } from '../services/image-processor';
import { mp4 } from '../../../../test/helpers/mp4';

const MB = 1024 * 1024;

const errorOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return { code: e.code, ...e.details[0] };
    throw e;
  }
  return null;
};

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#a33' } });

describe('what may be uploaded (NFR-SEC-09)', () => {
  it.each([
    ['image/jpeg', 10 * MB],
    ['image/png', 10 * MB],
    ['image/webp', 10 * MB],
    ['video/mp4', 15 * MB],
    ['application/pdf', 10 * MB],
  ])('takes %s up to its limit', (mime, limit) => {
    expect(errorOf(() => assertAnnounced(mime, limit))).toBeNull();
    expect(errorOf(() => assertAnnounced(mime, limit + 1))).toMatchObject({
      code: 'VALIDATION_FAILED',
      field: 'sizeBytes',
      limit,
    });
  });

  it.each(['image/svg+xml', 'image/heic', 'text/html', 'IMAGE/JPEG', 'toString', ''])(
    'refuses %j',
    (mime) => {
      expect(errorOf(() => assertAnnounced(mime, 1))).toMatchObject({ code: 'MEDIA_TYPE_NOT_ALLOWED' });
    },
  );

  it('knows the type by the first bytes', async () => {
    expect(sniff(await picture(2, 2).jpeg().toBuffer())).toBe('image/jpeg');
    expect(sniff(await picture(2, 2).png().toBuffer())).toBe('image/png');
    expect(sniff(await picture(2, 2).webp().toBuffer())).toBe('image/webp');
    expect(sniff(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniff(mp4(1))).toBe('video/mp4');
    expect(sniff(mp4(1, { brand: 'qt  ' }))).toBeNull();
    expect(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniff(Buffer.from('RIFF1234WAVE'))).toBeNull();
    expect(sniff(Buffer.alloc(0))).toBeNull();
  });
});

describe('content', () => {
  it.each<[string, Buffer, MediaType, string | null]>([
    ['a page named as a photo', Buffer.from('<html></html>'), 'image/jpeg', 'contentMismatch'],
    ['a PDF named as a photo', Buffer.from('%PDF-1.7'), 'image/png', 'contentMismatch'],
    ['a PDF', Buffer.from('%PDF-1.7'), 'application/pdf', null],
    ['a video of 30 seconds', mp4(30), 'video/mp4', null],
    ['a video that ends a few frames late', mp4(30.4), 'video/mp4', null],
    ['a video of 31 seconds', mp4(31), 'video/mp4', 'tooLong'],
    ['a video without a length', mp4(0), 'video/mp4', 'unreadable'],
    ['a video without a header', mp4(5).subarray(0, 24), 'video/mp4', 'unreadable'],
  ])('checks %s', (_name, file, type, issue) => {
    const error = errorOf(() => assertContent(file, type));
    if (issue === null) expect(error).toBeNull();
    else expect(error).toMatchObject({ code: 'MEDIA_TYPE_NOT_ALLOWED', issue });
  });

  it('reads the length of both header versions and survives broken boxes', () => {
    expect(mp4Seconds(mp4(12.5))).toBe(12.5);
    expect(mp4Seconds(mp4(12.5, { long: true }))).toBe(12.5);
    const broken = mp4(5);
    broken.writeUInt32BE(0xffffffff, 0);
    expect(mp4Seconds(broken)).toBeNull();
    broken.writeUInt32BE(3, 0);
    expect(mp4Seconds(broken)).toBeNull();
  });
});

describe('chunks', () => {
  it('gives the length of each chunk and what is missing', () => {
    const size = CHUNK_BYTES * 2 + 10;
    expect([0, 1, 2].map((i) => chunkLength(size, CHUNK_BYTES, i))).toEqual([CHUNK_BYTES, CHUNK_BYTES, 10]);
    expect(chunkLength(CHUNK_BYTES, CHUNK_BYTES, 0)).toBe(CHUNK_BYTES);
    expect(missingChunks(4, [2, 0])).toEqual([1, 3]);
    expect(missingChunks(2, [0, 1])).toEqual([]);
  });
});

describe('processImage (SecurityAndAccessControl §8)', () => {
  const EXIF = { IFD0: { Copyright: 'secret-place' } };

  it('shrinks to 4096 px, makes a JPEG thumbnail of 320 px and keeps the type', async () => {
    const file = await picture(5000, 1000).png().toBuffer();
    const { image, thumb } = await processImage(file, 'image/png', { keepExif: false });
    expect(await sharp(image).metadata()).toMatchObject({ format: 'png', width: 4096, height: 819 });
    expect(await sharp(thumb).metadata()).toMatchObject({ format: 'jpeg', width: 320, height: 64 });
  });

  it('does not enlarge a small picture', async () => {
    const file = await picture(40, 30).webp().toBuffer();
    const { image, thumb } = await processImage(file, 'image/webp', { keepExif: false });
    expect(await sharp(image).metadata()).toMatchObject({ format: 'webp', width: 40, height: 30 });
    expect(await sharp(thumb).metadata()).toMatchObject({ width: 40, height: 30 });
  });

  it('removes metadata and what is hidden behind the picture, and turns it upright', async () => {
    const photo = await picture(60, 40).withExif(EXIF).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const file = Buffer.concat([photo, Buffer.from('<script>alert(1)</script>')]);
    expect(file.includes('secret-place') || (await sharp(photo).metadata()).exif !== undefined).toBe(true);
    const { image } = await processImage(file, 'image/jpeg', { keepExif: false });
    expect(image.includes('<script>')).toBe(false);
    const meta = await sharp(image).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta).toMatchObject({ width: 40, height: 60 });
  });

  it('keeps the metadata of evidence', async () => {
    const file = await picture(60, 40).withExif(EXIF).jpeg().toBuffer();
    const { image } = await processImage(file, 'image/jpeg', { keepExif: true });
    expect((await sharp(image).metadata()).exif?.includes('secret-place')).toBe(true);
  });

  it('refuses a broken picture and one with too many pixels', async () => {
    const whole = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 3,
        noise: { type: 'gaussian', mean: 128, sigma: 40 },
        background: '#000',
      },
    })
      .jpeg()
      .toBuffer();
    const huge = await picture(10_000, 5_001).png().toBuffer();
    for (const [file, type] of [
      [whole.subarray(0, whole.length / 2), 'image/jpeg'],
      [huge, 'image/png'],
    ] as const) {
      await expect(processImage(file, type, { keepExif: false })).rejects.toMatchObject({
        code: 'MEDIA_TYPE_NOT_ALLOWED',
        details: [{ issue: 'unreadable' }],
      });
    }
  });
});
