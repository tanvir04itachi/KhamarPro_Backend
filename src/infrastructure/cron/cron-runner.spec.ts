import { CRONS } from '../../jobs/crons';
import { latestSlot } from './cron-runner.service';

describe('latestSlot', () => {
  it.each([
    // 03:30 in Dhaka is 21:30 UTC the day before.
    ['30 3 * * *', '2026-12-29T21:29:59.999Z', '2026-12-28T21:30:00.000Z'],
    ['30 3 * * *', '2026-12-29T21:30:00.000Z', '2026-12-29T21:30:00.000Z'],
    ['*/15 * * * *', '2026-12-30T10:44:59Z', '2026-12-30T10:30:00.000Z'],
    // Friday 09:00 in Dhaka; the 30th is a Wednesday.
    ['0 9 * * 5', '2026-12-30T10:00:00Z', '2026-12-25T03:00:00.000Z'],
    ['0 5 1 * *', '2026-12-31T22:59:00Z', '2026-11-30T23:00:00.000Z'],
    ['0 5 1 * *', '2026-12-31T23:00:00Z', '2026-12-31T23:00:00.000Z'],
  ])('%s at %s is due since %s', (cron, now, slot) => {
    expect(latestSlot(cron, new Date(now)).toISOString()).toBe(slot);
  });

  it('can read every scheduled job, and their names differ', () => {
    for (const c of CRONS) expect(latestSlot(c.cron, new Date('2026-12-30T00:00:00Z'))).toBeInstanceOf(Date);
    expect(new Set(CRONS.map((c) => c.job)).size).toBe(CRONS.length);
  });
});
