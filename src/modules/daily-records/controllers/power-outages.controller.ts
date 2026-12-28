import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  CreatePowerOutageDto,
  ListPowerOutagesQuery,
  OutagePeriodQuery,
  PowerOutageResponse,
  PowerOutageSummaryResponse,
  UpdatePowerOutageDto,
} from '../dto/power-outage.dto';
import { PowerOutagesService } from '../services/power-outages.service';

/** Power cuts of a farm (APIEndpoint §9.3; FR-DLY-13). */
@ApiTags('power-outages')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'farmId', kind: 'farm' })
@Controller('farms/:farmId/power-outages')
export class FarmPowerOutagesController {
  constructor(private readonly outages: PowerOutagesService) {}

  @Get()
  @Capability('daily.view')
  @ApiOperation({
    summary: 'Outages with generator use and the batches that carry the fuel, newest first (W-70)',
  })
  @ApiResponse({ status: 200, type: [PowerOutageResponse] })
  async list(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Query() query: ListPowerOutagesQuery,
  ): Promise<Envelope<unknown>> {
    const page = await this.outages.list(ctx, farmId, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Get('summary')
  @Capability('daily.view')
  @ApiOperation({ summary: 'Totals of a period, such as a month (W-70)' })
  @ApiResponse({ status: 200, type: PowerOutageSummaryResponse })
  async summary(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Query() query: OutagePeriodQuery,
  ): Promise<PowerOutageSummaryResponse> {
    return this.outages.summary(ctx, farmId, query);
  }

  @Post()
  @Capability('daily.create')
  @ApiOperation({
    summary: 'Record an outage (OWNER, MANAGER, WORKER; M-123)',
    description:
      'Without endAt the power is still out. 400 overlapsOutage when the time is already recorded.',
  })
  @ApiResponse({ status: 201, type: PowerOutageResponse })
  async create(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Body() dto: CreatePowerOutageDto,
  ): Promise<PowerOutageResponse> {
    return this.outages.create(ctx, farmId, dto);
  }
}

/** One outage. The service checks the farm access. */
@ApiTags('power-outages')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('power-outages')
export class PowerOutagesController {
  constructor(private readonly outages: PowerOutagesService) {}

  @Patch(':outageId')
  @Capability('daily.update_today')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Set the end, or correct the record (M-123)',
    description:
      'Everybody who records on the farm may end an ongoing outage. An ended one: a worker only their own, ' +
      'on the day it was written or ended; OWNER and MANAGER any.',
  })
  @ApiResponse({ status: 200, type: PowerOutageResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('outageId', IdParamPipe) outageId: string,
    @Body() dto: UpdatePowerOutageDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<PowerOutageResponse> {
    return this.outages.update(ctx, outageId, dto, expectedVersion(ifMatch, dto.version));
  }
}
