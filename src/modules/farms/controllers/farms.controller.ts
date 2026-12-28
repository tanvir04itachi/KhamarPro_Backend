import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { CreateFarmDto, FarmResponse, UpdateFarmDto } from '../dto/farm.dto';
import { CreateUnitDto, ListUnitsQuery, UnitResponse } from '../dto/unit.dto';
import { FarmsService } from '../services/farms.service';
import { UnitsService } from '../services/units.service';

/** Farms and the units inside them (APIEndpoint §6; FR-FRM-01..03, -11, -12). */
@ApiTags('farms')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('farms')
export class FarmsController {
  constructor(
    private readonly farms: FarmsService,
    private readonly units: UnitsService,
  ) {}

  @Get()
  @Capability('farm.view')
  @ApiOperation({ summary: 'Farms the member may see: all for an OWNER, else the assigned ones' })
  @ApiResponse({ status: 200, type: [FarmResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: PaginationQuery): Promise<Envelope<unknown>> {
    const page = await this.farms.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @HttpCode(201)
  @Capability('farm.create')
  @ApiOperation({
    summary: 'Create a farm (OWNER; FR-FRM-01, M-09)',
    description:
      'With a client id, the same farm again returns the first one; other data is 409 DUPLICATE_CLIENT_ID.',
  })
  @ApiResponse({ status: 201, type: FarmResponse })
  async create(@Ctx() ctx: RequestContext, @Body() dto: CreateFarmDto): Promise<FarmResponse> {
    return this.farms.create(ctx, dto);
  }

  @Get(':farmId')
  @Capability('farm.view')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  @ApiOperation({ summary: 'One farm; 404 when it is not assigned to the member' })
  @ApiResponse({ status: 200, type: FarmResponse })
  async get(@Ctx() ctx: RequestContext, @Param('farmId', IdParamPipe) farmId: string): Promise<FarmResponse> {
    return this.farms.get(ctx, farmId);
  }

  @Patch(':farmId')
  @Capability('farm.manage')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit a farm (OWNER, MANAGER)',
    description:
      'Fields left out stay; null clears an optional one. 409 VERSION_CONFLICT on a stale version.',
  })
  @ApiResponse({ status: 200, type: FarmResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Body() dto: UpdateFarmDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<FarmResponse> {
    return this.farms.update(ctx, farmId, dto, expectedVersion(ifMatch, dto.version));
  }

  @Delete(':farmId')
  @HttpCode(204)
  @Capability('farm.delete')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  @ApiOperation({
    summary: 'Soft-delete a farm with its units (OWNER)',
    description: '400 VALIDATION_FAILED hasActiveUnits while a unit is ACTIVE.',
  })
  @ApiResponse({ status: 204 })
  async remove(@Ctx() ctx: RequestContext, @Param('farmId', IdParamPipe) farmId: string): Promise<void> {
    await this.farms.remove(ctx, farmId);
  }

  @Get(':farmId/units')
  @Capability('farm.view')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  @ApiOperation({ summary: 'Sheds, ponds and ghers of a farm, by status if wanted (M-26)' })
  @ApiResponse({ status: 200, type: [UnitResponse] })
  async listUnits(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Query() query: ListUnitsQuery,
  ): Promise<Envelope<unknown>> {
    const page = await this.units.list(ctx, farmId, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post(':farmId/units')
  @HttpCode(201)
  @Capability('farm.manage')
  @FarmScope({ param: 'farmId', kind: 'farm' })
  @ApiOperation({
    summary: 'Add a shed, pond or gher (OWNER, MANAGER; FR-FRM-02, M-10)',
    description: 'areaSqm is the area normalised to m². With a client id, the same unit again is safe.',
  })
  @ApiResponse({ status: 201, type: UnitResponse })
  async createUnit(
    @Ctx() ctx: RequestContext,
    @Param('farmId', IdParamPipe) farmId: string,
    @Body() dto: CreateUnitDto,
  ): Promise<UnitResponse> {
    return this.units.create(ctx, farmId, dto);
  }
}
