import { type QuietHours } from '../../identity';

const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;
const DHAKA_OFFSET_MINUTES = 6 * 60;

function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** When the quiet hours that `now` lies in are over; null outside them. The same start and end: none. */
export function quietUntil(hours: QuietHours | null, now: Date): Date | null {
  if (!hours) return null;
  const start = minutesOf(hours.start);
  const length = (minutesOf(hours.end) - start + DAY_MINUTES) % DAY_MINUTES;
  const minuteOfDay = (Math.floor(now.getTime() / MINUTE_MS) + DHAKA_OFFSET_MINUTES) % DAY_MINUTES;
  const passed = (minuteOfDay - start + DAY_MINUTES) % DAY_MINUTES;
  if (passed >= length) return null;
  const thisMinute = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  return new Date(thisMinute + (length - passed) * MINUTE_MS);
}
