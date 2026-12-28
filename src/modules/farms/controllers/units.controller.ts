import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, FarmScope, type RequestContext } from '../../../common/auth';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import { ChangeUnitStatusDto, UnitResponse, UpdateUnitDto } from '../dto/unit.dto';
import { UnitsService } from '../services/units.service';

/** One unit (APIEndpoint §6; FR-FRM-02..05). 403 FORBIDDEN_FARM for an unassigned unit of a visible farm. */
@ApiTags('units')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@FarmScope({ param: 'unitId', kind: 'unit' })
@Controller('units')
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  @Get(':unitId')
  @Capability('farm.view')
  @ApiOperation({ summary: 'One unit with its status and last cycle end (M-27)' })
  @ApiResponse({ status: 200, type: UnitResponse })
  async get(@Ctx() ctx: RequestContext, @Param('unitId', IdParamPipe) unitId: string): Promise<UnitResponse> {
    return this.units.get(ctx, unitId);
  }

  @Patch(':unitId')
  @Capability('farm.manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit a unit (OWNER, MANAGER)',
    description: 'Fields left out stay; null clears an optional one. The status has its own endpoint.',
  })
  @ApiResponse({ status: 200, type: UnitResponse })
  async update(
    @Ctx() ctx: RequestContext,
    @Param('unitId', IdParamPipe) unitId: string,
    @Body() dto: UpdateUnitDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<UnitResponse> {
    return this.units.update(ctx, unitId, dto, expectedVersion(ifMatch, dto.version));
  }

  @Post(':unitId/status')
  @HttpCode(200)
  @Capability('farm.manage')
  @ApiOperation({
    summary: 'Change the unit status (FR-FRM-05)',
    description:
      'ACTIVE only from EMPTY or PREPARING, and not back to PREPARING; idle statuses change freely. ' +
      '400 VALIDATION_FAILED transition otherwise. Leaving ACTIVE sets lastCycleEnd.',
  })
  @ApiResponse({ status: 200, type: UnitResponse })
  async changeStatus(
    @Ctx() ctx: RequestContext,
    @Param('unitId', IdParamPipe) unitId: string,
    @Body() dto: ChangeUnitStatusDto,
  ): Promise<UnitResponse> {
    return this.units.changeStatus(ctx, unitId, dto);
  }
}
