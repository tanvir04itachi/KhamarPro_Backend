import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { type Response } from 'express';

import { Public } from '../../common/decorators/public.decorator';
import { DomainError } from '../../shared/errors/domain-error';
import { isMissing, LocalStorage } from './local.storage';
import { STORAGE_PORT, type StoragePort } from './storage.port';

/** Serves the signed links of the local driver. The signature is the permission, as with S3. */
@ApiExcludeController()
@Public()
@Controller('storage')
export class StorageController {
  constructor(@Inject(STORAGE_PORT) private readonly storage: StoragePort) {}

  @Get('file')
  file(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    const { bucket, key, type, exp, sig } = query;
    if (
      !(this.storage instanceof LocalStorage) ||
      typeof bucket !== 'string' ||
      typeof key !== 'string' ||
      typeof type !== 'string' ||
      typeof exp !== 'string' ||
      typeof sig !== 'string'
    ) {
      throw new DomainError('NOT_FOUND');
    }
    const path = this.storage.open({ bucket, key, type, exp, sig });
    res.set({
      'Content-Type': type,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    // Answers Range requests, which video players need. The folder itself is named .storage.
    return new Promise((done, fail) => {
      res.sendFile(path, { dotfiles: 'allow', cacheControl: false }, (error?: Error) => {
        // Once the headers are out the reader has left; there is nobody to answer.
        if (!error || res.headersSent) return done();
        // The error is JSON and must not be cached.
        res.removeHeader('Content-Type');
        res.removeHeader('Cache-Control');
        fail(isMissing(error) ? new DomainError('NOT_FOUND') : error);
      });
    });
  }
}
