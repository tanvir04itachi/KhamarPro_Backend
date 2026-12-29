import { Module } from '@nestjs/common';

import { MediaController } from './controllers/media.controller';
import { UploadsController } from './controllers/uploads.controller';
import { MediaRepository } from './repositories/media.repository';
import { MediaDirectoryService } from './services/media-directory.service';
import { MediaService } from './services/media.service';
import { UploadsService } from './services/uploads.service';

/** Photos, videos and documents: resumable upload and access (B17; DetailedFolderArchitecture: media/). */
@Module({
  controllers: [UploadsController, MediaController],
  providers: [MediaRepository, MediaDirectoryService, MediaService, UploadsService],
  exports: [MediaDirectoryService],
})
export class MediaModule {}
