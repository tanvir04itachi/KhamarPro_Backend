import { Global, Module } from '@nestjs/common';

import { CLOCK, SystemClock } from '../../shared/time/clock';

/** Provides the Clock; tests override CLOCK with a FixedClock. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useClass: SystemClock }],
  exports: [CLOCK],
})
export class ClockModule {}
