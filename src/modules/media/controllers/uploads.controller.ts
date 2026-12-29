import { Body, Controller, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { Ctx, type RequestContext, RequireTenant } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { DomainError } from '../../../shared/errors/domain-error';
import { ChunkResponse, CompletedUploadResponse, StartUploadDto, UploadResponse } from '../dto/media.dto';
import { UploadsService } from '../services/uploads.service';
import { tenantOf } from './tenant-of';

/** Resumable upload in chunks (APIEndpoint §27). The purpose decides which roles may upload. */
@ApiTags('media')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@RequireTenant()
@Controller('media/uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  @ApiOperation({
    summary: 'Start an upload, or continue it after an interruption',
    description: 'The same id again returns the chunks that have arrived.',
  })
  @ApiResponse({ status: 201, type: UploadResponse })
  async start(@Ctx() ctx: RequestContext, @Body() dto: StartUploadDto): Promise<UploadResponse> {
    return this.uploads.start(ctx, tenantOf(ctx), dto);
  }

  @Put(':uploadId/chunks/:index')
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiOperation({
    summary: 'Send one chunk',
    description: 'Index from 0. Every chunk has chunkSize bytes, the last one the rest. In any order.',
  })
  @ApiResponse({ status: 200, type: ChunkResponse })
  async chunk(
    @Ctx() ctx: RequestContext,
    @Param('uploadId', IdParamPipe) uploadId: string,
    @Param('index') index: string,
    @Body() body: unknown,
  ): Promise<ChunkResponse> {
    if (!/^\d{1,4}$/.test(index)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'index', issue: 'isInt' }]);
    }
    if (!Buffer.isBuffer(body)) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'Content-Type', issue: 'equals', expected: 'application/octet-stream' },
      ]);
    }
    return this.uploads.putChunk(ctx, tenantOf(ctx), uploadId, Number(index), body);
  }

  @Post(':uploadId/complete')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Check and store the file',
    description:
      '400 chunks/missing or sha256/mismatch: send what is missing, then again. ' +
      '400 MEDIA_TYPE_NOT_ALLOWED: the file is refused for good.',
  })
  @ApiResponse({ status: 200, type: CompletedUploadResponse })
  async complete(
    @Ctx() ctx: RequestContext,
    @Param('uploadId', IdParamPipe) uploadId: string,
  ): Promise<CompletedUploadResponse> {
    return this.uploads.complete(ctx, tenantOf(ctx), uploadId);
  }
}
