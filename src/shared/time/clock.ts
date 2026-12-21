import { dhakaDate, type LocalDate } from '@khamarpro/shared';

/** Time source. Services inject Clock instead of calling Date.now() (CodingStandards §2). */
export interface Clock {
  /** Current instant (UTC). */
  now(): Date;
  /** Today's Asia/Dhaka business date. */
  today(): LocalDate;
}

export const CLOCK = Symbol('CLOCK');

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  today(): LocalDate {
    return dhakaDate(this.now());
  }
}

/** Test clock: fixed until moved with `set` or `advance`. */
export class FixedClock implements Clock {
  private current: Date;

  constructor(instant: Date | string) {
    this.current = new Date(instant);
    if (Number.isNaN(this.current.getTime())) throw new RangeError('FixedClock needs a valid instant');
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  today(): LocalDate {
    return dhakaDate(this.current);
  }

  set(instant: Date | string): void {
    this.current = new Date(instant);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
