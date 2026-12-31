import { type AlertType, type SpeciesGroup } from '@prisma/client';

import alertRules from '../../../../prisma/seed/catalog/alert-rule-defaults.json';
import { LocalDate } from '../../../shared';
import { type Threshold } from '../../alert-thresholds';
import { resolve, rulesFor } from '../../alert-thresholds/domain/threshold.rules';
import { type AlertRule } from '../../catalog';
import { type BatchFacts, type TaskFact } from '../domain/batch-facts';
import { BATCH_EVALUATORS, type Signal } from '../domain/evaluators';

const RULES: AlertRule[] = alertRules.map((r) => ({
  type: r.type as AlertType,
  group: r.species_group as SpeciesGroup | null,
  severity: r.severity as AlertRule['severity'],
  dedupeHours: r.dedupe_hours,
  params: r.params,
  checklist: [],
  suggestions: [],
}));
const on = (date: string): LocalDate => LocalDate.parse(date);
const TODAY = on('2026-12-28');

/** 1000 broilers, 18 days old. */
const facts = (over: Partial<BatchFacts> = {}): BatchFacts => ({
  today: TODAY,
  startDate: on('2026-12-10'),
  initialQty: 1000,
  initialAvgWeightKg: null,
  group: 'POULTRY',
  curves: [
    { day: 7, weightG: '190', feedGPerDay: '35', cumFcr: '0.90' },
    { day: 14, weightG: '480', feedGPerDay: '75', cumFcr: '1.05' },
    { day: 21, weightG: '950', feedGPerDay: '120', cumFcr: '1.25' },
  ],
  days: [],
  sold: [],
  sample: null,
  tasks: [],
  suspicion: null,
  withdrawalBlockedUntil: null,
  ...over,
});
const day = (date: string, mortality = 0, feedKg = '0', culls = 0): BatchFacts['days'][number] => ({
  date: on(date),
  mortality,
  culls,
  feedKg,
});
const task = (id: string, dueDate: string, over: Partial<TaskFact> = {}): TaskFact => ({
  id,
  itemKey: id,
  kind: 'VACCINATION',
  nameBn: 'টিকা',
  nameEn: 'Vaccine',
  dueDate: on(dueDate),
  ...over,
});

function check(type: AlertType, f: BatchFacts, open: string | null = null, params = {}): Signal | null {
  const [rule] = rulesFor(RULES, f.group).filter((r) => r.type === type);
  if (!rule) throw new Error(`no rule for ${type}`);
  const threshold: Threshold = resolve(rule, [{ level: 'BATCH', params }]);
  return BATCH_EVALUATORS.get(type)?.evaluate(f, threshold, open) ?? null;
}

describe('alert evaluators (DomainModel §6)', () => {
  describe('MORTALITY_SPIKE', () => {
    const spike = (days: BatchFacts['days'], open?: string, over: Partial<BatchFacts> = {}) =>
      check('MORTALITY_SPIKE', facts({ days, ...over }), open);

    it('counts only the birds that were not sold', () => {
      const sold = [{ date: on('2026-12-26'), count: 900, weightKg: '1800' }];
      const days = [day('2026-12-27', 2)];
      expect(spike(days)).toBeNull();
      expect(spike(days, undefined, { sold })).toMatchObject({ params: { mortality: 2, pct: '2.00' } });
    });

    it('names the latest day with too many deaths', () => {
      const days = [day('2026-12-26', 8), day('2026-12-27', 7), day('2026-12-28', 1)];
      expect(spike(days)).toEqual({
        occasion: '2026-12-27',
        params: {
          date: '2026-12-27',
          mortality: 7,
          alive: 992,
          pct: '0.71',
          average: null,
          above: ['PCT'],
        },
      });
    });

    it('needs all days before for the average, and leaves out culled animals', () => {
      const before = [day('2026-12-25', 1), day('2026-12-26', 1), day('2026-12-27', 1)];
      expect(spike([...before, day('2026-12-28', 3)])).toMatchObject({
        params: { above: ['AVERAGE'], average: '1.0', alive: 997 },
      });
      expect(spike([...before.slice(1), day('2026-12-28', 3)])).toBeNull();
      expect(spike([...before, day('2026-12-28', 2, '0', 40)])).toBeNull();
    });

    it('leaves old days alone, unless an alert about the day is open', () => {
      const old = [day('2026-12-24', 50)];
      expect(spike(old)).toBeNull();
      expect(spike(old, '2026-12-24')).toMatchObject({ occasion: '2026-12-24' });
      expect(spike([day('2026-12-24', 1)], '2026-12-24')).toBeNull();
      expect(spike([day('2026-12-25', 50)])).toMatchObject({ occasion: '2026-12-25' });
    });

    it('uses the lower limit of fish', () => {
      const days = [day('2026-12-28', 4)];
      expect(spike(days)).toBeNull();
      expect(spike(days, undefined, { group: 'FISH' })).toMatchObject({ params: { pct: '0.40' } });
    });
  });

  describe('FEED_DEVIATION', () => {
    const feed = (days: BatchFacts['days'], over: Partial<BatchFacts> = {}) =>
      check('FEED_DEVIATION', facts({ days, ...over }));

    // Day 17: 75 + 3/7 × 45 = 94.286 g for each of 1000 birds.
    it('compares the last day that is over with the target for its age', () => {
      expect(feed([day('2026-12-27', 0, '109')])).toEqual({
        occasion: '2026-12-27',
        params: { date: '2026-12-27', feedKg: '109', targetKg: '94.286', deviationPct: '15.6' },
      });
      expect(feed([day('2026-12-27', 0, '108')])).toBeNull();
      expect(feed([day('2026-12-27', 0, '80')])).toMatchObject({ params: { deviationPct: '-15.2' } });
    });

    it('says nothing about today, about a day without feed or about last week', () => {
      expect(feed([day('2026-12-28', 0, '10')])).toBeNull();
      expect(feed([day('2026-12-27', 3)])).toBeNull();
      expect(feed([day('2026-12-24', 0, '10')])).toBeNull();
    });

    it('counts only the birds that were alive, and needs a curve', () => {
      expect(feed([day('2026-12-26', 100), day('2026-12-27', 0, '94')])).toBeNull();
      expect(feed([day('2026-12-26', 200), day('2026-12-27', 0, '94')])).not.toBeNull();
      expect(feed([day('2026-12-27', 0, '10')], { curves: [] })).toBeNull();
    });
  });

  describe('FCR_DRIFT and WEIGHT_LAG', () => {
    const sample = { id: 's1', date: on('2026-12-24'), avgWeightKg: '0.480' };

    it('take feed and weight as of the weighing, not of today', () => {
      const eaten = [day('2026-12-20', 0, '300'), day('2026-12-24', 0, '250')];
      expect(check('FCR_DRIFT', facts({ days: eaten, sample }))).toBeNull();
      const later = [...eaten, day('2026-12-27', 0, '500')];
      expect(check('FCR_DRIFT', facts({ days: later, sample }))).toBeNull();
      const more = [day('2026-12-20', 0, '353')];
      // 353 / 480 is below the target; 553 / 480 = 1.152 is more than 0.1 above 1.05.
      expect(check('FCR_DRIFT', facts({ days: more, sample }))).toBeNull();
      expect(check('FCR_DRIFT', facts({ days: [day('2026-12-20', 0, '553')], sample }))).toEqual({
        occasion: '2026-12-24',
        params: { date: '2026-12-24', sampleId: 's1', fcr: '1.15', targetFcr: '1.05' },
      });
    });

    it('count what was sold before the weighing as grown', () => {
      const sold = [
        { date: on('2026-12-22'), count: 100, weightKg: '45' },
        { date: on('2026-12-25'), count: 100, weightKg: '50' },
      ];
      // 553 / (900 × 0.48 + 45).
      const f = facts({ days: [day('2026-12-20', 0, '553')], sample, sold });
      expect(check('FCR_DRIFT', f)).toMatchObject({ params: { fcr: '1.16' } });
    });

    it('count only the weight that fish gained, and need their weight at placement', () => {
      const f = { group: 'FISH' as const, sample, days: [day('2026-12-20', 0, '553')] };
      expect(check('FCR_DRIFT', facts(f))).toBeNull();
      expect(check('FCR_DRIFT', facts({ ...f, initialAvgWeightKg: '0.100' }))).toMatchObject({
        params: { fcr: '1.46' },
      });
    });

    it('find a weight more than 8% below the curve', () => {
      const weighed = (avgWeightKg: string) =>
        check('WEIGHT_LAG', facts({ sample: { ...sample, avgWeightKg } }));
      expect(weighed('0.4416')).toBeNull();
      expect(weighed('0.700')).toBeNull();
      expect(weighed('0.440')).toEqual({
        occasion: '2026-12-24',
        params: {
          date: '2026-12-24',
          sampleId: 's1',
          avgWeightKg: '0.440',
          targetKg: '0.480',
          belowPct: '8.3',
        },
      });
      expect(check('WEIGHT_LAG', facts())).toBeNull();
    });
  });

  describe('tasks', () => {
    it('are due from two days before, new again the day before and on the day (AC-07)', () => {
      const due = (dueDate: string) => check('VACCINATION_DUE', facts({ tasks: [task('a', dueDate)] }));
      expect(due('2026-12-31')).toBeNull();
      expect(due('2026-12-30')?.occasion).toBe('a:SOON');
      expect(due('2026-12-29')?.occasion).toBe('a:TOMORROW');
      expect(due('2026-12-28')?.occasion).toBe('a:TODAY');
      expect(due('2026-12-27')).toBeNull();
    });

    it('are overdue from the day after, treatments too, a check never', () => {
      const tasks = [
        task('a', '2026-12-20', { kind: 'TREATMENT' }),
        task('b', '2026-12-27'),
        task('c', '2026-12-28'),
        task('d', '2026-12-20', { kind: 'CHECK' }),
      ];
      const signal = check('VACCINATION_OVERDUE', facts({ tasks }));
      expect(signal?.occasion).toBe('a:2026-12-20,b:2026-12-27');
      expect(signal?.params['tasks']).toMatchObject([
        { taskId: 'a', dueDate: '2026-12-20' },
        { taskId: 'b' },
      ]);
      expect(check('VACCINATION_OVERDUE', facts({ tasks }), null, { daysAfter: 2 })?.occasion).toBe(
        'a:2026-12-20',
      );
    });

    it('ask for the newest weighing only, until somebody weighed', () => {
      const weigh = { kind: 'SAMPLING' as const, itemKey: 'WEEKLY' };
      const tasks = [task('a', '2026-12-21', weigh), task('b', '2026-12-28', weigh)];
      expect(check('SAMPLING_DUE', facts({ tasks }))?.occasion).toBe('b');
      const sample = { id: 's', date: on('2026-12-24'), avgWeightKg: '0.5' };
      expect(check('SAMPLING_DUE', facts({ tasks: tasks.slice(0, 1), sample }))).toBeNull();
      expect(check('SAMPLING_DUE', facts({ tasks, sample }))?.occasion).toBe('b');
      expect(check('SAMPLING_DUE', facts({ tasks: [task('c', '2026-12-29', weigh)] }))).toBeNull();
    });
  });

  it('NOTIFIABLE_DISEASE names the record, and leaves old history alone', () => {
    const seen = (date: string, open: string | null = null) =>
      check('NOTIFIABLE_DISEASE', facts({ suspicion: { eventId: 'e', date: on(date) } }), open);
    expect(seen('2026-12-14')).toMatchObject({ occasion: 'e', params: { healthEventId: 'e' } });
    expect(seen('2026-12-13')).toBeNull();
    expect(seen('2026-12-13', 'e')).not.toBeNull();
    expect(check('NOTIFIABLE_DISEASE', facts())).toBeNull();
  });
});
