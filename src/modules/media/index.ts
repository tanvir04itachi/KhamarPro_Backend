/** Public API of the media module (CodingStandards §3: other modules import only from here). */
export { MediaModule } from './media.module';
export { CHUNK_BYTES } from './domain/media-file';
export { MediaDirectoryService, type MediaOwner } from './services/media-directory.service';
