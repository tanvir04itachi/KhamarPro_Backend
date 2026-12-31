import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { CLOCK, type Clock } from '../../shared/time/clock';
import { FakePushAdapter } from './fake.adapter';
import { FcmPushAdapter, parseFcmAccount } from './fcm.adapter';
import { LogPushAdapter } from './log.adapter';
import { PUSH_PORT, type PushPort } from './push.port';

type PushEnv = Pick<AppConfig['env'], 'PUSH_PROVIDER' | 'FCM_PROJECT_ID' | 'FCM_SERVICE_ACCOUNT_JSON'>;

/** Picks the adapter from PUSH_PROVIDER. */
export function createPushAdapter(env: PushEnv, clock: Clock): PushPort {
  switch (env.PUSH_PROVIDER) {
    case 'fake':
      return new FakePushAdapter();
    case 'log':
      return new LogPushAdapter();
    case 'fcm': {
      const account = parseFcmAccount(env.FCM_SERVICE_ACCOUNT_JSON ?? '', env.FCM_PROJECT_ID ?? '');
      if (!account) throw new Error('FCM_SERVICE_ACCOUNT_JSON is not the key file of a service account');
      return new FcmPushAdapter(account, clock);
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PUSH_PORT,
      inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock): PushPort => createPushAdapter(config.env, clock),
    },
  ],
  exports: [PUSH_PORT],
})
export class PushModule {}
