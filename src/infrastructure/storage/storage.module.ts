import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { CLOCK, type Clock } from '../../shared/time/clock';
import { LocalStorage } from './local.storage';
import { StorageController } from './storage.controller';
import { STORAGE_PORT, type StoragePort } from './storage.port';

/** Picks the driver from STORAGE_DRIVER. S3 needs an account and settings that come with hosting. */
export function createStorage(env: AppConfig['env'], clock: Clock): StoragePort {
  switch (env.STORAGE_DRIVER) {
    case 'local':
      return new LocalStorage(
        env.STORAGE_LOCAL_DIR,
        { media: env.STORAGE_BUCKET_MEDIA, exports: env.STORAGE_BUCKET_EXPORTS },
        clock,
      );
    case 's3':
      throw new Error('STORAGE_DRIVER=s3: the driver is added when hosting starts; use local');
  }
}

@Global()
@Module({
  controllers: [StorageController],
  providers: [
    {
      provide: STORAGE_PORT,
      inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock): StoragePort => createStorage(config.env, clock),
    },
  ],
  exports: [STORAGE_PORT],
})
export class StorageModule {}
