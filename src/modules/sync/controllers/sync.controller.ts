import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Ctx, type RequestContext } from '../../../common/auth';
import {
  PullQuery,
  PullResponse,
  PushDto,
  PushResponse,
  StatusQuery,
  SyncStatusResponse,
} from '../dto/sync.dto';
import { ChangeFeedService } from '../services/change-feed.service';
import { PushService } from '../services/push.service';

/** Offline sync of the Android app (APIEndpoint §26, SyncProtocol). Covers all tenants of the user. */
@ApiTags('sync')
@ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(
    private readonly pusher: PushService,
    private readonly feed: ChangeFeedService,
  ) {}

  @Post('push')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Apply the outbox, at most 500 ops and 2 MB',
    description:
      'In order, each op by itself: one that is REJECTED does not stop the others. Permissions are those of ' +
      'the REST endpoints, checked per op. X-Tenant-Id is not used.',
  })
  @ApiResponse({ status: 200, type: PushResponse })
  async push(@Ctx() ctx: RequestContext, @Body() dto: PushDto): Promise<PushResponse> {
    return this.pusher.push(ctx, dto);
  }

  @Get('pull')
  @ApiOperation({
    summary: 'What changed since a token, limited to what the user may see',
    description: 'Call again with nextToken while hasMore. X-Tenant-Id is not used.',
  })
  @ApiResponse({ status: 200, type: PullResponse })
  async pull(@Ctx() ctx: RequestContext, @Query() query: PullQuery): Promise<PullResponse> {
    return this.feed.pull(ctx, query);
  }

  @Get('status')
  @ApiOperation({ summary: 'Server time, minimum app version, catalog version, full resync needed' })
  @ApiResponse({ status: 200, type: SyncStatusResponse })
  async status(@Ctx() ctx: RequestContext, @Query() query: StatusQuery): Promise<SyncStatusResponse> {
    return this.feed.status(ctx, query);
  }
}
