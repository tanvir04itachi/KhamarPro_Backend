import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';

import { Ctx, type RequestContext, RequireTenant } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { MediaService } from '../services/media.service';
import { tenantOf } from './tenant-of';

/** Reading files (APIEndpoint §27). Who sees the record sees its files. */
@ApiTags('media')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@RequireTenant()
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get(':mediaId')
  @ApiOperation({ summary: 'Redirect to a link that works for 5 minutes' })
  @ApiResponse({ status: 302 })
  async file(
    @Ctx() ctx: RequestContext,
    @Param('mediaId', IdParamPipe) mediaId: string,
    @Res() res: Response,
  ): Promise<void> {
    redirect(res, await this.media.link(ctx, tenantOf(ctx), mediaId, 'file'));
  }

  @Get(':mediaId/thumb')
  @ApiOperation({ summary: 'The same for the thumbnail (JPEG); 404 for videos and PDFs' })
  @ApiResponse({ status: 302 })
  async thumb(
    @Ctx() ctx: RequestContext,
    @Param('mediaId', IdParamPipe) mediaId: string,
    @Res() res: Response,
  ): Promise<void> {
    redirect(res, await this.media.link(ctx, tenantOf(ctx), mediaId, 'thumb'));
  }
}

function redirect(res: Response, url: string): void {
  // The link ends before a cached redirect would.
  res.set('Cache-Control', 'no-store').redirect(302, url);
}
