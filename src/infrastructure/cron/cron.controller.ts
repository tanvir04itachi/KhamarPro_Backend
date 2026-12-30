import { createHash, timingSafeEqual } from 'node:crypto';

import { Controller, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { Public } from '../../common/decorators/public.decorator';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { DomainError } from '../../shared/errors/domain-error';
import { CronRunner, type CronTick } from './cron-runner.service';

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();

/** The external tick (APIEndpoint §33). CRON_SECRET is the permission; without one nobody may call it. */
@ApiExcludeController()
@Public()
@Controller('internal/cron')
export class CronController {
  constructor(
    private readonly cron: CronRunner,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('tick')
  @HttpCode(200)
  async tick(@Headers('x-cron-secret') given?: string): Promise<{ taken: CronTick[] }> {
    const secret = this.config.env.CRON_SECRET;
    if (!secret || !given || !timingSafeEqual(digest(given), digest(secret))) {
      throw new DomainError('UNAUTHENTICATED');
    }
    return { taken: await this.cron.tick() };
  }
}
