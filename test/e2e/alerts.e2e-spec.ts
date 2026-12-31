import { JobRegistry } from '../../src/infrastructure/queue';
import { uuid7 } from '../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Alert = Body & {
  id: string;
  type: string;
  status: string;
  version: number;
  params: Body;
  checklist: Body[];
};

const HOUR = 60 * 60 * 1000;
const symptom = '0193d000-0005-7000-8000-000000000001';

/** B26 through the real app: records, their jobs, the scheduled checks, the inbox, thresholds and sync. */
describe('Alerts (B26) over HTTP, jobs and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;
  let otherFarm: string;

  const send = (method: 'post' | 'put', path: string, body: Body = {}, who = owner) =>
    world.call(who, method, path, owner.tenantId).send(body);
  const get = (path: string, who = owner, tenantId = owner.tenantId) =>
    world.call(who, 'get', path, tenantId);
  const inbox = async (query = '', who = owner): Promise<Alert[]> =>
    (await get(`/alerts?${query}`, who).expect(200)).body.data as Alert[];
  const one = async (id?: string): Promise<Alert> =>
    (await get(`/alerts/${id}`).expect(200)).body.data as Alert;
  const alertsOf = async (batchId: string, type?: string, status?: string): Promise<Alert[]> =>
    inbox(
      `batchId=${batchId}${type === undefined ? '' : `&type=${type}`}${status === undefined ? '' : `&status=${status}`}`,
    );
  const issueOf = (res: { body: Body }): unknown => (res.body['error'] as { details: Body[] }).details[0];

  /** What the worker does: runs the alert jobs that wait, also those that these make. */
  const work = async (): Promise<number> => {
    let done = 0;
    for (;;) {
      const jobs = await world.admin.jobOutbox.findMany({
        where: { queue: 'alert-eval' },
        orderBy: { id: 'asc' },
      });
      if (jobs.length === 0) return done;
      await world.admin.jobOutbox.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
      for (const job of jobs) {
        await world.service(JobRegistry).run('alert-eval', job.payload);
        done += 1;
      }
    }
  };
  const cron = async (check: 'BATCHES' | 'STOCK' | 'MISSING_ENTRY', slot = world.clock.now()) => {
    await work();
    await world
      .service(JobRegistry)
      .run('alert-eval', { kind: 'ALL_TENANTS', check, slot: slot.toISOString() });
    await work();
  };
  const record = async (batchId: string, body: Body, who = owner): Promise<Body & { id: string }> => {
    const res = await send('post', `/batches/${batchId}/daily-records`, { recordDate: TODAY, ...body }, who);
    expect(res.status).toBe(201);
    return { ...(res.body.data as Body & { id: string }), warnings: res.body.warnings };
  };
  const newBatch = async (body: Body = {}): Promise<string> => (await world.batch(owner, farmId, body)).id;
  const spike = async (batchId: string): Promise<Alert> => {
    await record(batchId, { mortality: 12 });
    await work();
    const [alert, ...more] = await alertsOf(batchId, 'MORTALITY_SPIKE');
    if (!alert || more.length > 0) throw new Error('expected one alert');
    return alert;
  };

  beforeAll(async () => {
    world = await SyncWorld.start({ ACCESS_TOKEN_TTL_SEC: '9999999', REFRESH_TOKEN_TTL_DAYS: '90' });
    [owner, manager, worker] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [accountant, stranger] = [await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarm = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
  }, 180_000);

  afterEach(() => world.clock.set(NOW));
  afterAll(() => world?.stop());

  describe('after a record', () => {
    it('a mortality spike becomes one critical alert, and the person who wrote it is told at once', async () => {
      const id = await newBatch();
      const saved = await record(id, { mortality: 12 }, worker);
      expect(saved).toMatchObject({ mortalityHigh: true, warnings: [{ code: 'MORTALITY_HIGH' }] });
      const [job] = await world.admin.jobOutbox.findMany({ where: { jobId: `alert:batch:${id}` } });
      expect(job).toMatchObject({ queue: 'alert-eval', tenantId: owner.tenantId });
      expect(job?.runAt.getTime()).toBe(new Date(NOW).getTime() + 2_000);
      await work();
      const [alert, ...more] = await alertsOf(id);
      expect(more).toEqual([]);
      expect(alert).toMatchObject({
        type: 'MORTALITY_SPIKE',
        severity: 'CRITICAL',
        status: 'OPEN',
        farmId,
        batchId: id,
        farmName: FARM['name'],
        params: { date: TODAY, mortality: 12, alive: 1000, pct: '1.20', above: ['PCT'] },
        threshold: { level: 'PLATFORM', params: { dailyPctAbove: '0.5' } },
        advisory: true,
        checklist: [],
        resolution: null,
      });
      expect(alert?.['batchCode']).toEqual(expect.any(String));
      expect(await one(alert?.id)).toEqual(alert);
    });

    it('checking again changes nothing, more deaths update it, a correction ends it', async () => {
      const id = await newBatch();
      const entry = await record(id, { mortality: 12 });
      await work();
      const [alert] = await alertsOf(id);
      await world.service(JobRegistry).run('alert-eval', {
        kind: 'BATCH',
        tenantId: owner.tenantId,
        batchId: id,
      });
      expect(await alertsOf(id)).toEqual([alert]);

      await record(id, { mortality: 3 }, worker);
      await work();
      expect(await alertsOf(id)).toMatchObject([{ id: alert?.id, version: 2, params: { mortality: 15 } }]);

      const correct = await world
        .call(owner, 'patch', `/daily-records/${entry.id}`, owner.tenantId)
        .send({ version: 1, mortality: 1 });
      expect(correct.status).toBe(200);
      expect(correct.body.data).toMatchObject({ mortalityHigh: false });
      await work();
      expect(await alertsOf(id)).toEqual([]);
      expect(await alertsOf(id, 'MORTALITY_SPIKE', 'RESOLVED')).toMatchObject([
        { id: alert?.id, resolution: 'CLEARED', resolvedBy: null },
      ]);
    });

    it('a second day joins an alert nobody has seen, but not one that somebody has', async () => {
      const id = await newBatch();
      await record(id, { mortality: 12, recordDate: '2026-12-26' });
      await work();
      const [first] = await alertsOf(id);
      await record(id, { mortality: 13, recordDate: '2026-12-27' });
      await work();
      expect(await alertsOf(id)).toMatchObject([{ id: first?.id, params: { date: '2026-12-27' } }]);

      await send('post', `/alerts/${first?.id}/acknowledge`).expect(200);
      await record(id, { mortality: 14 });
      await work();
      const [second, ...more] = await alertsOf(id);
      expect(more).toEqual([]);
      expect(second).toMatchObject({ status: 'OPEN', params: { date: TODAY, mortality: 14 } });
      expect(second?.id).not.toBe(first?.id);
      expect(await one(first?.id)).toMatchObject({
        status: 'RESOLVED',
        resolution: 'SUPERSEDED',
      });
    });

    it('what a person resolved does not come back', async () => {
      const id = await newBatch();
      const alert = await spike(id);
      await send('post', `/alerts/${alert.id}/resolve`, { note: ' ফ্যান ঠিক করা হয়েছে ' }).expect(200);
      await record(id, { mortality: 1 });
      await work();
      expect(await alertsOf(id)).toEqual([]);
      expect(await one(alert.id)).toMatchObject({
        resolution: 'PERSON',
        resolvedBy: owner.userId,
        resolutionNote: 'ফ্যান ঠিক করা হয়েছে',
      });
    });

    it('feed far from the target and a low weight', async () => {
      const id = await newBatch();
      const day = { recordDate: '2026-12-27' };
      await record(id, { ...day, mortality: 0, feed: [{ itemId: null, qty: '60', qtyUnit: 'KG' }] });
      await send('post', `/batches/${id}/samples`, {
        sampleDate: '2026-12-24',
        sampleCount: 10,
        totalWeightKg: '4',
      }).expect(201);
      await work();
      const alerts = await alertsOf(id);
      expect(alerts.map((a) => a.type).sort()).toEqual(['FEED_DEVIATION', 'WEIGHT_LAG']);
      expect(alerts.find((a) => a.type === 'FEED_DEVIATION')?.params).toMatchObject({
        feedKg: '60.000',
        targetKg: '94.286',
        deviationPct: '-36.4',
      });
      expect(alerts.find((a) => a.type === 'WEIGHT_LAG')?.params).toMatchObject({ belowPct: '16.7' });
    });

    it('a suspected notifiable disease, for those who may read diseases', async () => {
      const id = await newBatch();
      const event = (
        await send(
          'post',
          `/batches/${id}/health-events`,
          { type: 'DISEASE', eventDate: TODAY, symptomIds: [symptom] },
          worker,
        ).expect(201)
      ).body.data as Body;
      await work();
      const [alert] = await alertsOf(id);
      expect(alert).toMatchObject({
        type: 'NOTIFIABLE_DISEASE',
        severity: 'CRITICAL',
        params: { healthEventId: event['id'] },
      });
      expect(await inbox(`batchId=${id}`, worker)).toHaveLength(1);
      expect(await inbox(`batchId=${id}`, accountant)).toEqual([]);
      await get(`/alerts/${alert?.id}`, accountant).expect(404);
      await send('post', `/health-events/${String(event['id'])}/cancel`, { reason: 'ভুল' }).expect(200);
      await work();
      expect(await alertsOf(id)).toEqual([]);
    });

    it('closing the batch ends its alerts', async () => {
      const id = await newBatch();
      const alert = await spike(id);
      await send('post', `/batches/${id}/close`, { lost: 988, reason: 'বন্যা' }).expect(200);
      await work();
      expect(await one(alert.id)).toMatchObject({
        status: 'RESOLVED',
        resolution: 'BATCH_CLOSED',
      });
    });
  });

  describe('scheduled checks', () => {
    it('remind of a vaccination before and on the day (AC-07), and when it is late', async () => {
      const id = await newBatch({ startDate: '2026-12-20' });
      // Day 5 and day 10: the 25th and the 30th.
      const due = () => alertsOf(id, 'VACCINATION_DUE');
      await work();
      expect(await due()).toEqual([]);
      world.clock.set('2026-12-28T01:00:00Z');
      await cron('BATCHES');
      const [soon] = await due();
      expect(soon).toMatchObject({
        severity: 'INFO',
        params: { tasks: [{ nameEn: 'Gumboro vaccination', dueDate: '2026-12-30' }] },
      });
      const [late] = await alertsOf(id, 'VACCINATION_OVERDUE');
      expect(late).toMatchObject({ severity: 'WARNING', params: { tasks: [{ dueDate: '2026-12-25' }] } });

      // Seconds under a day later, and nobody has seen the first one.
      world.clock.set('2026-12-29T00:59:58Z');
      await cron('BATCHES');
      const [tomorrow] = await due();
      expect(tomorrow?.id).not.toBe(soon?.id);
      world.clock.set('2026-12-30T01:00:00Z');
      await cron('BATCHES');
      const [today, ...more] = await due();
      expect(more).toEqual([]);
      expect(today?.id).not.toBe(tomorrow?.id);
      expect((await alertsOf(id, 'VACCINATION_OVERDUE')).map((a) => a.id)).toEqual([late?.id]);

      const tasks = (await get(`/batches/${id}/schedule`).expect(200)).body.data as (Body & { id: string })[];
      const gumboro = tasks.find((t) => t['itemKey'] === 'GUMBORO');
      await send('post', `/schedule-tasks/${gumboro?.id}/skip`, { reason: 'x' }).expect(200);
      await work();
      expect(await due()).toEqual([]);
    });

    it('a missing entry after the cutoff, until somebody writes it', async () => {
      const id = await newBatch();
      const placed = await newBatch({ startDate: TODAY });
      const written = await newBatch();
      await record(written, { mortality: 0 });
      const missing = (batchId: string) => alertsOf(batchId, 'MISSING_ENTRY');

      world.clock.set('2026-12-28T13:00:05Z');
      await cron('MISSING_ENTRY', new Date('2026-12-28T13:00:00Z'));
      expect(await missing(id)).toEqual([]);
      world.clock.set('2026-12-28T14:00:05Z');
      await cron('MISSING_ENTRY', new Date('2026-12-28T14:00:00Z'));
      expect(await missing(id)).toMatchObject([
        { severity: 'WARNING', params: { date: TODAY, cutoff: '20:00' } },
      ]);
      expect(await missing(placed)).toEqual([]);
      expect(await missing(written)).toEqual([]);

      await record(id, { mortality: 0 });
      await work();
      expect(await missing(id)).toEqual([]);
    });

    it('feed for less than 3 days, until more is bought, and what expires soon', async () => {
      const farm = (await world.create(owner, '/farms', FARM)).id;
      const { id } = await world.batch(owner, farm);
      const item = async (body: Body): Promise<string> =>
        (await world.create(owner, '/inventory/items', body)).id;
      const supplierId = (await world.create(owner, '/suppliers', { type: 'FEED', name: 'দোকান' })).id;
      const feed = await item({ name: 'গ্রোয়ার', category: 'FEED', unit: 'KG', packSizeKg: '50' });
      const drug = await item({ name: 'ওষুধ', category: 'MEDICINE', unit: 'PIECE', withdrawalDays: 5 });
      const buy = async (itemId: string, qty: string, qtyUnit: string, over: Body = {}): Promise<void> => {
        await send('post', '/inventory/purchases', {
          farmId: farm,
          supplierId,
          purchaseDate: '2026-12-20',
          paymentStatus: 'PAID',
          paymentMethod: 'CASH',
          lines: [{ itemId, qty, qtyUnit, unitPrice: '10', ...over }],
        }).expect(201);
      };
      await buy(feed, '200', 'KG');
      await buy(drug, '100', 'PIECE', { expiryDate: '2027-01-10' });
      const farmAlerts = () => inbox(`farmId=${farm}`);
      await record(id, { mortality: 0, feed: [{ itemId: feed, qty: '100', qtyUnit: 'KG' }] });
      await work();
      const low = (await farmAlerts()).filter((a) => a.type === 'LOW_STOCK');
      expect(low).toMatchObject([
        {
          batchId: null,
          unitId: null,
          params: { daysRemaining: '1.0', onHandKg: '100.000', dailyUseKg: '100.000' },
        },
      ]);
      expect(JSON.stringify(low)).not.toMatch(/cost|value|price/i);
      expect((await farmAlerts()).some((a) => a.type === 'EXPIRY')).toBe(false);

      await buy(feed, '1000', 'KG');
      await work();
      expect((await farmAlerts()).filter((a) => a.type === 'LOW_STOCK')).toEqual([]);

      await cron('STOCK');
      const [expiry] = (await farmAlerts()).filter((a) => a.type === 'EXPIRY');
      expect(expiry).toMatchObject({
        severity: 'INFO',
        params: { count: 1, lots: [{ itemId: drug, expiryDate: '2027-01-10' }] },
      });
      world.clock.advance(24 * HOUR);
      await cron('STOCK');
      expect((await farmAlerts()).filter((a) => a.type === 'EXPIRY')).toEqual([expiry]);
    });
  });

  describe('the inbox', () => {
    it('acknowledge, snooze and resolve, each safe to repeat', async () => {
      const alert = await spike(await newBatch());
      const act = async (action: string, body: Body = {}, who = worker) =>
        (await send('post', `/alerts/${alert.id}/${action}`, body, who).expect(200)).body.data as Alert;
      const seen = await act('acknowledge');
      expect(seen).toMatchObject({ status: 'ACKNOWLEDGED', acknowledgedBy: worker.userId, version: 2 });
      expect(await act('acknowledge', {}, manager)).toEqual(seen);

      const until = new Date(world.clock.now().getTime() + 6 * HOUR).toISOString();
      const snoozed = await act('snooze', { until });
      expect(snoozed).toMatchObject({ status: 'SNOOZED', snoozedUntil: until, snoozedBy: worker.userId });
      expect(await act('snooze', { until })).toEqual(snoozed);
      const has = async (status: string) =>
        (await inbox(`status=${status}&batchId=${String(alert['batchId'])}`)).map((a) => a.id);
      expect(await has('SNOOZED')).toEqual([alert.id]);
      expect(await has('OPEN')).toEqual([]);
      world.clock.advance(6 * HOUR);
      expect(await has('SNOOZED')).toEqual([]);
      expect(await has('OPEN')).toEqual([alert.id]);
      expect(await one(alert.id)).toMatchObject({ status: 'OPEN' });

      await send('post', `/alerts/${alert.id}/resolve`, {}, worker).expect(403);
      const done = await act('resolve', { note: 'ঠিক আছে' }, manager);
      expect(done).toMatchObject({ status: 'RESOLVED', resolvedBy: manager.userId });
      expect(await act('resolve', { note: 'অন্য' }, manager)).toEqual(done);
      expect(await act('acknowledge')).toEqual(done);
      expect(await has('RESOLVED')).toEqual([alert.id]);
    });

    it('refuses a wrong snooze, filter or note', async () => {
      const alert = await spike(await newBatch());
      const snooze = (until: string) => send('post', `/alerts/${alert.id}/snooze`, { until }).expect(400);
      expect(issueOf(await snooze(NOW))).toEqual({ field: 'until', issue: 'inPast' });
      expect(issueOf(await snooze('2027-01-03T19:00:01Z'))).toEqual({ field: 'until', issue: 'tooLate' });
      await snooze('2026-12-29');
      await send('post', `/alerts/${alert.id}/resolve`, { note: '  ' }).expect(400);
      await get('/alerts?status=NEW').expect(400);
      await get('/alerts?cursor=bad').expect(400);
    });

    it('ticks a checklist that an expert has entered', async () => {
      const item = { key: 'CALL_VET', textBn: 'পশু চিকিৎসককে ফোন দিন', textEn: 'Call the vet' };
      const where = { type: 'MORTALITY_SPIKE', group: 'POULTRY' } as const;
      await world.admin.alertRuleDefault.updateMany({ where, data: { checklist: [item] } });
      const alert = await spike(await newBatch());
      await world.admin.alertRuleDefault.updateMany({ where, data: { checklist: [] } });
      expect(alert.checklist).toEqual([{ ...item, done: false, doneBy: null, doneAt: null }]);
      const tick = (body: Body) => send('post', `/alerts/${alert.id}/checklist`, body, worker);
      expect((await tick({ itemKey: item.key, done: true }).expect(200)).body.data).toMatchObject({
        checklist: [{ done: true, doneBy: worker.userId, doneAt: new Date(NOW).toISOString() }],
      });
      expect((await tick({ itemKey: item.key, done: false }).expect(200)).body.data).toMatchObject({
        checklist: [{ done: false, doneBy: null }],
      });
      expect(issueOf(await tick({ itemKey: 'X', done: true }).expect(400))).toMatchObject({
        issue: 'notFound',
      });
    });

    it('shows each member only their places, newest first, in pages', async () => {
      const mine = await world.batch(owner, farmId);
      const beside = await world.batch(owner, farmId);
      const far = await world.batch(owner, otherFarm);
      const [a, b] = [await spike(mine.id), await spike(beside.id)];
      world.clock.advance(1_000);
      const c = await spike(far.id);
      const limited = await world.signUp();
      await world.join(owner, limited, 'WORKER', [farmId], [mine.unitId]);
      expect((await inbox('type=MORTALITY_SPIKE', limited)).map((x) => x.id)).toEqual([a.id]);
      await get(`/alerts/${b.id}`, limited).expect(404);
      await send('post', `/alerts/${b.id}/acknowledge`, {}, limited).expect(404);
      await get(`/alerts?farmId=${otherFarm}`, worker).expect(404);
      await get(`/alerts/${c.id}`, worker).expect(404);
      await get(`/alerts/${a.id}`, stranger, stranger.tenantId).expect(404);
      await send('post', `/alerts/${a.id}/acknowledge`, {}, accountant).expect(403);

      const all: string[] = [];
      let cursor: string | null = null;
      do {
        const after: string = cursor === null ? '' : `&cursor=${cursor}`;
        const page = (await get(`/alerts?limit=2${after}`).expect(200)).body;
        all.push(...(page.data as Alert[]).map((x) => x.id));
        cursor = (page.meta as { nextCursor: string | null }).nextCursor;
      } while (cursor !== null);
      expect(all).toEqual((await inbox('limit=200')).map((x) => x.id));
      expect(all.indexOf(c.id)).toBeLessThan(all.indexOf(a.id));
    });
  });

  describe('thresholds (FR-ALT-02, FR-ALT-13)', () => {
    const put = (body: Body, who = owner) => send('put', '/alert-thresholds', body, who);
    const effective = async (query: string, type: string): Promise<Body | undefined> =>
      ((await get(`/alert-thresholds?${query}`).expect(200)).body.data as Body[]).find(
        (t) => t['type'] === type,
      );

    it('the most specific level wins, and the alerts use it', async () => {
      const farm = (await world.create(owner, '/farms', FARM)).id;
      const { id } = await world.batch(owner, farm);
      const type = 'MORTALITY_SPIKE';
      await put({ scope: 'FARM', scopeId: farm, type, params: { dailyPctAbove: '2' } }).expect(200);
      expect(await effective(`batchId=${id}`, type)).toMatchObject({
        level: 'FARM',
        params: { dailyPctAbove: '2', averageMultiplier: '2', averageDays: 3 },
      });
      expect(await record(id, { mortality: 12 })).toMatchObject({ mortalityHigh: false });
      await work();
      expect(await alertsOf(id)).toEqual([]);

      const own = await put({ scope: 'BATCH', scopeId: id, type, params: { dailyPctAbove: '1' } });
      expect(own.body.data).toMatchObject([
        { level: 'BATCH', levels: [{ level: 'PLATFORM' }, { level: 'FARM' }, { level: 'BATCH' }] },
      ]);
      await record(id, { mortality: 1 });
      await work();
      expect(await alertsOf(id)).toMatchObject([
        { threshold: { level: 'BATCH' }, params: { mortality: 13 } },
      ]);

      await put({ scope: 'BATCH', scopeId: id, type, params: null }).expect(200);
      expect(await effective(`batchId=${id}`, type)).toMatchObject({ level: 'FARM' });
    });

    it('the stock screen and the cutoff follow them too', async () => {
      const farm = (await world.create(owner, '/farms', FARM)).id;
      await put({ scope: 'FARM', scopeId: farm, type: 'LOW_STOCK', params: { feedDaysBelow: '5' } });
      expect((await get(`/inventory/stock?farmId=${farm}`).expect(200)).body.data as Body).toMatchObject({
        feed: { lowBelowDays: '5' },
      });
      const { id } = await world.batch(owner, farm);
      await put({ scope: 'TENANT', type: 'MISSING_ENTRY', params: { cutoff: '18:00' } }).expect(200);
      world.clock.set('2026-12-28T12:00:05Z');
      await cron('MISSING_ENTRY', new Date('2026-12-28T12:00:00Z'));
      expect(await alertsOf(id, 'MISSING_ENTRY')).toMatchObject([
        { params: { cutoff: '18:00' }, threshold: { level: 'TENANT' } },
      ]);
      await put({ scope: 'TENANT', type: 'MISSING_ENTRY', params: null }).expect(200);
    });

    it('checks who, where and what', async () => {
      const fish = { scope: 'FARM', scopeId: farmId, type: 'FEED_DEVIATION' };
      await put({ ...fish, params: { deviationPctAbove: '20' } }, manager).expect(403);
      await get('/alert-thresholds', worker).expect(403);
      await get(`/alert-thresholds?farmId=${otherFarm}`, manager).expect(404);
      const refused = async (body: Body) => issueOf(await put({ ...fish, ...body }).expect(400));
      expect(await refused({ params: { deviationPctAbove: '0' } })).toEqual({
        field: 'params.deviationPctAbove',
        issue: 'invalid',
      });
      expect(await refused({ params: { x: '1' } })).toMatchObject({ issue: 'notSupported' });
      expect(await refused({ params: {} })).toMatchObject({ issue: 'empty' });
      expect(await refused({ scope: 'TENANT', params: null })).toMatchObject({ issue: 'notForTenant' });
      expect(await refused({ scopeId: undefined, params: null })).toMatchObject({ issue: 'required' });
      const batch = await newBatch();
      const low = { scope: 'BATCH', scopeId: batch, type: 'LOW_STOCK', params: { feedDaysBelow: '5' } };
      expect(await refused(low)).toMatchObject({ issue: 'notForBatch' });
      await put({ ...fish, type: 'PRICE_MOVE', params: null }).expect(400);
      await put({ ...fish, scopeId: uuid7(), params: null }).expect(404);
    });
  });

  describe('the sync (FR-ALT-12)', () => {
    it('brings alerts to the phones, and what was done offline back', async () => {
      const id = await newBatch();
      const { nextToken } = await world.pull(worker);
      await world.push(worker, [
        op(owner.tenantId, 'daily_record', 'INSERT', uuid7(), {
          batchId: id,
          recordDate: TODAY,
          mortality: 12,
          clientCreatedAt: NOW,
        }),
      ]);
      await work();
      const down = (await world.pull(worker, nextToken)).changes.filter((c) => c.entity === 'alert');
      expect(down).toMatchObject([{ version: 1, row: { type: 'MORTALITY_SPIKE', status: 'OPEN' } }]);
      const alertId = down[0]?.id ?? '';

      world.clock.advance(5 * HOUR);
      const act = (who: Phone, payload: Body) =>
        world.one(who, op(owner.tenantId, 'alert', 'ACTION', alertId, payload));
      const at = '2026-12-27T20:00:00.000Z';
      expect(await act(worker, { action: 'ACK', clientCreatedAt: at })).toMatchObject({
        status: 'APPLIED',
        serverVersion: 2,
      });
      const row = () => world.admin.alert.findUniqueOrThrow({ where: { id: alertId } });
      expect(await row()).toMatchObject({
        acknowledgedBy: worker.userId,
        acknowledgedDeviceId: worker.deviceId,
        acknowledgedAt: new Date(at),
      });
      // Snoozed offline for two hours, sent after five: open again.
      const until = '2026-12-27T22:00:00.000Z';
      expect(await act(worker, { action: 'SNOOZE', until, clientCreatedAt: at })).toMatchObject({
        status: 'APPLIED',
      });
      expect(await alertsOf(id)).toMatchObject([{ status: 'OPEN', snoozedUntil: until }]);
      expect(await act(worker, { action: 'RESOLVE' })).toMatchObject({
        status: 'REJECTED',
        error: { code: 'FORBIDDEN_ROLE' },
      });
      expect(await act(worker, { action: 'DELETE' })).toMatchObject({ status: 'REJECTED' });
      expect(await act(accountant, { action: 'ACK' })).toMatchObject({ status: 'REJECTED' });
      expect(await act(manager, { action: 'RESOLVE', note: 'ঠিক' })).toMatchObject({ status: 'APPLIED' });
      // Too late, but not an error the phone would have to show.
      expect(await act(worker, { action: 'ACK' })).toMatchObject({ status: 'APPLIED' });
      expect(await row()).toMatchObject({ status: 'RESOLVED', resolvedDeviceId: manager.deviceId });
    });

    it('a phone gets no alert it may not read, and no old ones', async () => {
      const id = await newBatch();
      await send('post', `/batches/${id}/health-events`, {
        type: 'DISEASE',
        eventDate: TODAY,
        symptomIds: [symptom],
      }).expect(201);
      const old = await spike(id);
      await send('post', `/alerts/${old.id}/resolve`).expect(200);
      const phoneOf = async (who: Phone) =>
        (await world.pull(who, undefined, 500)).changes
          .filter((c) => c.entity === 'alert' && c.row?.['batchId'] === id)
          .map((c) => c.row?.['type'])
          .sort();
      expect(await phoneOf(worker)).toEqual(['MORTALITY_SPIKE', 'NOTIFIABLE_DISEASE']);
      expect(await phoneOf(accountant)).toEqual(['MORTALITY_SPIKE']);
      world.clock.advance(31 * 24 * HOUR);
      expect(await phoneOf(worker)).toEqual(['NOTIFIABLE_DISEASE']);
    });
  });

  it('without SMS alerts (the default) the screens can tell', async () => {
    expect((await get('/notification-preferences').expect(200)).body.data).toMatchObject({
      smsEnabled: false,
    });
    expect((await get('/sms-usage').expect(200)).body.data).toMatchObject({
      enabled: false,
      segmentsSent: 0,
    });
  });

  it('a job for a batch of another tenant finds nothing', async () => {
    const id = await newBatch();
    await record(id, { mortality: 12 });
    await world.admin.jobOutbox.deleteMany({ where: { queue: 'alert-eval' } });
    await world
      .service(JobRegistry)
      .run('alert-eval', { kind: 'BATCH', tenantId: stranger.tenantId, batchId: id });
    expect(await alertsOf(id)).toEqual([]);
  });
});
