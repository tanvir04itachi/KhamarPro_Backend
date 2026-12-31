import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Ctx, type RequestContext, RequireTenant } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  DeviceResponse,
  MeResponse,
  MyTenantResponse,
  PermissionsResponse,
  PushTokenDto,
  UpdateMeDto,
} from '../dto/me.dto';
import { MeService } from '../services/me.service';

/** The signed-in user (APIEndpoint §4). Any role; X-Tenant-Id only for /me/permissions. */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get()
  @ApiOperation({ summary: 'Own profile and display preferences' })
  @ApiResponse({ status: 200, type: MeResponse })
  async profile(@Ctx() ctx: RequestContext): Promise<MeResponse> {
    return this.me.profile(ctx);
  }

  @Patch()
  @ApiOperation({ summary: 'Change name, language, numerals, high contrast or quiet hours' })
  @ApiResponse({ status: 200, type: MeResponse })
  async update(@Ctx() ctx: RequestContext, @Body() dto: UpdateMeDto): Promise<MeResponse> {
    return this.me.update(ctx, dto);
  }

  @Get('tenants')
  @ApiOperation({
    summary: 'Tenants the user can switch to, with role and farm assignments',
    description: 'Memberships first, then live consultant access grants (access GRANT, with expiresAt).',
  })
  @ApiResponse({ status: 200, type: [MyTenantResponse] })
  async tenants(@Ctx() ctx: RequestContext): Promise<MyTenantResponse[]> {
    return this.me.tenants(ctx);
  }

  @Get('permissions')
  @RequireTenant()
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Effective capabilities and farm scope for the active tenant' })
  @ApiResponse({ status: 200, type: PermissionsResponse })
  permissions(@Ctx() ctx: RequestContext): PermissionsResponse {
    return this.me.permissions(ctx);
  }

  @Post('push-tokens')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Get push messages on this device',
    description: 'Send it after every login and whenever Firebase gives a new token. Safe to repeat.',
  })
  @ApiResponse({ status: 204 })
  async setPushToken(@Ctx() ctx: RequestContext, @Body() dto: PushTokenDto): Promise<void> {
    await this.me.setPushToken(ctx, dto);
  }

  @Get('devices')
  @ApiOperation({ summary: 'Devices the user has signed in on' })
  @ApiResponse({ status: 200, type: [DeviceResponse] })
  async devices(@Ctx() ctx: RequestContext): Promise<DeviceResponse[]> {
    return this.me.devices(ctx);
  }

  @Delete('devices/:deviceId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Sign a device out for good (FR-USR-05)',
    description: 'Ends its sessions at once.',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'Not one of the user’s devices' })
  async revokeDevice(
    @Ctx() ctx: RequestContext,
    @Param('deviceId', IdParamPipe) deviceId: string,
  ): Promise<void> {
    await this.me.revokeDevice(ctx, deviceId);
  }
}
