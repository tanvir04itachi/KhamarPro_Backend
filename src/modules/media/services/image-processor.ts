import sharp, { type Sharp } from 'sharp';

import { type MediaType, notAllowed } from '../domain/media-file';

/** SecurityAndAccessControl §8. */
const MAX_EDGE = 4096;
const THUMB_EDGE = 320;
/** A small file can unpack to gigabytes; a phone photo has up to 50 megapixels. */
const MAX_PIXELS = 50_000_000;

export interface ProcessedImage {
  readonly image: Buffer;
  /** Always JPEG. */
  readonly thumb: Buffer;
}

export const THUMB_TYPE = 'image/jpeg';

const inside = (image: Sharp, edge: number): Sharp =>
  image.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });

/**
 * Writes the picture anew, which drops everything hidden in the file (SecurityAndAccessControl §8), turns
 * it upright and makes the thumbnail. Metadata such as the place is removed too, unless `keepExif`.
 */
export async function processImage(
  file: Buffer,
  type: MediaType,
  options: { readonly keepExif: boolean },
): Promise<ProcessedImage> {
  try {
    const source = sharp(file, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).autoOrient();
    const large = inside(source.clone(), MAX_EDGE);
    if (options.keepExif) large.keepExif();
    const encoded =
      type === 'image/png' ? large.png() : type === 'image/webp' ? large.webp() : large.jpeg({ quality: 80 });
    const small = inside(source.clone(), THUMB_EDGE).flatten({ background: '#fff' }).jpeg({ quality: 70 });
    return { image: await encoded.toBuffer(), thumb: await small.toBuffer() };
  } catch {
    // Broken, or too many pixels: sending the same file again cannot help.
    throw notAllowed('unreadable');
  }
}
