import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { FakeSmsAdapter } from './fake.adapter';
import { LogSmsAdapter } from './log.adapter';
import { SMS_PORT, type SmsPort } from './sms.port';

/** Picks the SMS adapter from SMS_PROVIDER. Paid providers are added at launch (FreeTierDeployment §6). */
export function createSmsAdapter(provider: AppConfig['env']['SMS_PROVIDER']): SmsPort {
  switch (provider) {
    case 'fake':
      return new FakeSmsAdapter();
    case 'log':
      return new LogSmsAdapter();
    case 'sslwireless':
    case 'alphasms':
      throw new Error(`SMS_PROVIDER=${provider}: the provider adapter is added at launch; use fake or log`);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: SMS_PORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): SmsPort => createSmsAdapter(config.env.SMS_PROVIDER),
    },
  ],
  exports: [SMS_PORT],
})
export class SmsModule {}
