import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { type HealthReport, HealthService } from './health.service';

@ApiTags('ops')
@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('health')
  @ApiOperation({
    summary: 'Liveness with database SELECT 1 and Redis PING',
    description:
      'Public, no auth. Returns { status, version, env, pdfRenderer, otpMode, checks }. Pinged every 5 min ' +
      'by UptimeRobot, which keeps the free Render service and Supabase project awake (APIEndpoint §33).',
  })
  @ApiResponse({ status: 200, description: 'All checks up' })
  @ApiResponse({ status: 503, description: 'SERVICE_UNAVAILABLE; details name the failed checks' })
  async liveness(): Promise<HealthReport> {
    return this.health.report();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness (database, Redis); for the platform, not for clients' })
  @ApiResponse({ status: 200, description: 'Ready' })
  @ApiResponse({ status: 503, description: 'SERVICE_UNAVAILABLE' })
  async readiness(): Promise<HealthReport> {
    return this.health.report();
  }
}
