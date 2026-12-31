import { JobRegistry } from '../../src/infrastructure/queue';
import { IntegrationError } from '../../src/integrations/integration-error';
import { TOKEN_GONE } from '../../src/integrations/push';
import { type QueueName } from '../../src/jobs/queue-names';
import { uuid7 } from '../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const symptom = '0193d000-0005-7000-8000-000000000001';

/** B27 through the real app: from a record to the phones of those who are told. SMS alerts are on here. */
describe('Notifications (B27) over HTTP, jobs and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let vet: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;
  let names: Map<string, string>;
  const guests: string[] = [];

  const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, who = owner) =>
    world.call(who, method, path, owner.tenantId);
  const tokenOf = (who: Phone): string => `token-${who.userId}`;
  const register = (who: Phone, token = tokenOf(who)) =>
    world.call(who, 'post', '/me/push-tokens').send({ token, platform: 'ANDROID' }).expect(204);
  const forget = (who: Phone) =>
    world.admin.device.updateMany({ where: { userId: who.userId }, data: { pushToken: null } });
  const prefer = (who: Phone, body: Body) =>
    call('put', '/notification-preferences', who)
      .send({ push: true, sms: true, ...body })
      .expect(200);
  const quiet = (who: Phone, quietHours: Body | null) =>
    world.call(who, 'patch', '/me').send({ quietHours }).expect(200);

  /** What the relay and the worker do: every job whose time has come, and those it makes. */
  const work = async (): Promise<unknown[]> => {
    const errors: unknown[] = [];
    for (;;) {
      const now = world.clock.now();
      const jobs = await world.admin.jobOutbox.findMany({
        where: { runAt: { lte: now }, queue: { not: 'kpi-rollup' } },
        orderBy: [{ runAt: 'asc' }, { id: 'asc' }],
      });
      if (jobs.length === 0) return errors;
      await world.admin.jobOutbox.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
      for (const job of jobs) {
        await world
          .service(JobRegistry)
          .run(job.queue as QueueName, job.payload)
          .catch((error: unknown) => errors.push(error));
      }
    }
  };
  /** Lets the time pass that a new record is given to be joined by others. */
  const settle = async (): Promise<unknown[]> => {
    world.clock.advance(3_000);
    return work();
  };
  const cron = async (check: 'BATCHES' | 'MISSING_ENTRY'): Promise<void> => {
    const slot = world.clock.now().toISOString();
    await world.service(JobRegistry).run('alert-eval', { kind: 'ALL_TENANTS', check, slot });
    await work();
  };

  const newBatch = async (body: Body = {}): Promise<string> => (await world.batch(owner, farmId, body)).id;
  const record = async (batchId: string, body: Body): Promise<void> => {
    await call('post', `/batches/${batchId}/daily-records`)
      .send({ recordDate: TODAY, mortality: 0, ...body })
      .expect(201);
  };
  const alertOf = async (batchId: string): Promise<string> =>
    (await world.admin.alert.findFirstOrThrow({ where: { batchId }, orderBy: { id: 'desc' } })).id;
  /** A critical alert; returns its id. */
  const spike = async (): Promise<string> => {
    const id = await newBatch();
    await record(id, { mortality: 12 });
    expect(await settle()).toEqual([]);
    return alertOf(id);
  };
  /** A warning: too little feed yesterday. */
  const lowFeed = async (): Promise<string> => {
    const id = await newBatch();
    await record(id, { recordDate: '2026-12-27', feed: [{ itemId: null, qty: '60', qtyUnit: 'KG' }] });
    expect(await settle()).toEqual([]);
    return alertOf(id);
  };

  /** Somebody else in the farm, for one test. */
  const guest = async (name: string, unitIds: string[] = []): Promise<Phone> => {
    const phone = await world.signUp();
    names.set(phone.userId, name);
    await world.join(owner, phone, 'WORKER', [farmId], unitIds);
    await register(phone);
    guests.push(phone.userId);
    return phone;
  };

  const who = (userId: string): string => names.get(userId) ?? '?';
  /** Who got a push about an alert. */
  const pushed = (alertId: string): string[] =>
    world.pushes
      .messages()
      .filter((m) => m.data['alertId'] === alertId)
      .map((m) => who(m.token.replace('token-', '')))
      .sort();
  const rows = (alertId: string, channel?: 'PUSH' | 'SMS' | 'IN_APP') =>
    world.admin.notification.findMany({
      where: { alertId, ...(channel ? { channel } : {}) },
      orderBy: { id: 'asc' },
    });
  const told = async (alertId: string, channel: 'PUSH' | 'SMS' | 'IN_APP', status = 'SENT') =>
    (await rows(alertId, channel))
      .filter((n) => n.status === status)
      .map((n) => who(n.userId))
      .sort();
  const smsCount = () => world.sms.messages().filter((m) => m.purpose === 'ALERT').length;
  const list = async (person = owner, query = ''): Promise<Body[]> =>
    (await call('get', `/notifications?${query}`, person).expect(200)).body.data as Body[];
  const usage = async (): Promise<Body> => (await call('get', '/sms-usage').expect(200)).body.data as Body;

  beforeAll(async () => {
    world = await SyncWorld.start({
      ACCESS_TOKEN_TTL_SEC: '99999999',
      REFRESH_TOKEN_TTL_DAYS: '300',
      SMS_ALERTS_ENABLED: 'true',
    });
    [owner, manager, worker] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [vet, accountant, stranger] = [await world.signUp(), await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, vet, 'VET', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
    names = new Map(
      Object.entries({ owner, manager, worker, vet, accountant, stranger }).map(([n, p]) => [p.userId, n]),
    );
  }, 180_000);

  beforeEach(async () => {
    world.clock.set(NOW);
    await world.admin.jobOutbox.deleteMany();
    await world.admin.notificationPref.deleteMany();
    await world.admin.smsUsage.deleteMany();
    await world.admin.device.updateMany({ data: { lastSeenAt: new Date(NOW) } });
    for (const phone of [owner, manager, worker, vet, accountant, stranger]) await register(phone);
  });
  afterEach(async () => {
    const membership = { tenantId: owner.tenantId, userId: { in: guests.splice(0) } };
    await world.admin.farmAccess.deleteMany({ where: { membership } });
    await world.admin.membership.deleteMany({ where: membership });
    await world.admin.accessGrant.deleteMany();
  });
  afterAll(() => world?.stop());

  describe('who is told, and how', () => {
    it('a spike a worker syncs reaches everybody concerned within 2 minutes, also at night (AC-08)', async () => {
      await quiet(owner, { start: '22:00', end: '06:00' });
      const batchId = await newBatch();
      await settle();
      const start = world.clock.now().getTime();
      const entry = { batchId, recordDate: TODAY, mortality: 12 };
      const saved = await world.one(worker, op(owner.tenantId, 'daily_record', 'INSERT', uuid7(), entry));
      expect(saved.status).toBe('APPLIED');
      while ((await world.admin.notification.count({ where: { alert: { batchId }, status: 'SENT' } })) < 12) {
        const next = await world.admin.jobOutbox.findFirstOrThrow({ orderBy: { runAt: 'asc' } });
        world.clock.set(new Date(Math.max(next.runAt.getTime(), world.clock.now().getTime())).toISOString());
        expect(world.clock.now().getTime() - start).toBeLessThan(2 * MINUTE);
        expect(await work()).toEqual([]);
      }
      const alertId = await alertOf(batchId);
      const all = ['manager', 'owner', 'vet', 'worker'];
      expect(pushed(alertId)).toEqual(all);
      expect(await told(alertId, 'SMS')).toEqual(all);
      expect(await told(alertId, 'IN_APP')).toEqual(all);
      expect(world.pushes.messages().at(-1)).toMatchObject({
        title: 'মৃত্যুহার বৃদ্ধি',
        body: 'শেড: আজ ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।',
        urgent: true,
        collapseKey: alertId,
        data: {
          tenantId: owner.tenantId,
          alertId,
          farmId,
          batchId,
          type: 'MORTALITY_SPIKE',
          reason: 'RAISED',
        },
      });
      expect(world.sms.lastTo(owner.mobile)?.text).toBe('সতর্ক! শেড: আজ ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।');
      await quiet(owner, null);

      // The same job once more tells nobody twice.
      const before = [world.pushes.messages().length, smsCount()];
      const job = { tenantId: owner.tenantId, alertId, reason: 'RAISED' as const };
      await world.service(JobRegistry).run('notify-alert', job);
      await work();
      expect([world.pushes.messages().length, smsCount()]).toEqual(before);
      expect(await rows(alertId)).toHaveLength(12);
    });

    it('a vaccination: the day before and on the day (AC-07), by SMS to who has no app', async () => {
      await forget(worker);
      const batchId = await newBatch({ startDate: '2026-12-20' });
      await settle();
      const due = async (at: string): Promise<string> => {
        world.clock.set(at);
        await cron('BATCHES');
        const where = { batchId, type: 'VACCINATION_DUE' } as const;
        return (await world.admin.alert.findFirstOrThrow({ where, orderBy: { id: 'desc' } })).id;
      };
      const dayBefore = await due('2026-12-29T01:00:00Z');
      const onTheDay = await due('2026-12-30T01:00:00Z');
      expect(onTheDay).not.toBe(dayBefore);
      for (const id of [dayBefore, onTheDay]) {
        expect(pushed(id)).toEqual(['manager', 'owner']);
        expect(await told(id, 'SMS')).toEqual(['worker']);
      }
      const texts = world.sms.messages().filter((m) => m.to === worker.mobile);
      expect(texts.some((m) => /গামবোরো টিকা আগামীকাল। অ্যাপে চিহ্ন দিন।$/.test(m.text))).toBe(true);
      expect(texts.some((m) => /গামবোরো টিকা আজ। অ্যাপে চিহ্ন দিন।$/.test(m.text))).toBe(true);
    });

    it('a warning: no vet, and no SMS while the app is in use', async () => {
      await forget(worker);
      await world.admin.device.updateMany({
        where: { userId: manager.userId },
        data: { lastSeenAt: new Date(world.clock.now().getTime() - 8 * DAY) },
      });
      const alertId = await lowFeed();
      expect(pushed(alertId)).toEqual(['manager', 'owner']);
      expect(await told(alertId, 'SMS')).toEqual(['manager', 'worker']);
      expect(await told(alertId, 'IN_APP')).toEqual(['manager', 'owner', 'worker']);
    });

    it('only those who may see the place', async () => {
      const own = await world.batch(owner, farmId);
      await guest('elsewhere', [own.unitId]);
      expect(pushed(await spike())).not.toContain('elsewhere');
      await record(own.id, { mortality: 12 });
      await settle();
      expect(pushed(await alertOf(own.id))).toContain('elsewhere');

      const otherFarm = (await world.create(owner, '/farms', FARM)).id;
      const other = await world.batch(owner, otherFarm);
      await record(other.id, { mortality: 12 });
      await settle();
      expect(await told(await alertOf(other.id), 'IN_APP')).toEqual(['owner']);
    });

    it('a consultant while the grant lasts, about its farms', async () => {
      const consultant = await world.signUp();
      names.set(consultant.userId, 'consultant');
      await register(consultant);
      const expiresAt = new Date(world.clock.now().getTime() + DAY).toISOString();
      await call('post', '/access-grants')
        .send({ mobile: consultant.mobile, role: 'VET', farmIds: [farmId], expiresAt })
        .expect(201);
      const during = await spike();
      expect(pushed(during)).toContain('consultant');
      expect(await told(during, 'SMS')).toContain('consultant');
      world.clock.advance(DAY);
      const after = await spike();
      expect(await told(after, 'IN_APP')).toEqual(['manager', 'owner', 'vet', 'worker']);
    });

    it('nobody hears of an alert that is over', async () => {
      const id = await newBatch();
      await record(id, { mortality: 12 });
      world.clock.advance(3_000);
      const [job] = await world.admin.jobOutbox.findMany({ where: { jobId: `alert:batch:${id}` } });
      await world.service(JobRegistry).run('alert-eval', job?.payload);
      const alertId = await alertOf(id);
      await call('post', `/alerts/${alertId}/resolve`).send({}).expect(200);
      await work();
      expect(await rows(alertId)).toEqual([]);
    });
  });

  describe('quiet hours and preferences (FR-NOT-02)', () => {
    const night = { start: '22:00', end: '06:00' };
    afterEach(() => quiet(owner, null));

    it('what is not critical waits until the morning, if it still matters then', async () => {
      await quiet(owner, night);
      const [kept, over, seen] = [await lowFeed(), await lowFeed(), await lowFeed()];
      expect(pushed(kept)).toEqual(['manager', 'worker']);
      expect(await told(kept, 'PUSH', 'QUEUED')).toEqual(['owner']);
      expect((await list()).map((n) => n['alertId'])).toEqual(expect.arrayContaining([kept, over, seen]));
      await call('post', `/alerts/${over}/resolve`).send({}).expect(200);
      await call('post', `/alerts/${seen}/acknowledge`).send({}).expect(200);

      world.clock.set('2026-12-27T23:59:59Z');
      await work();
      expect(pushed(kept)).toEqual(['manager', 'worker']);
      world.clock.set('2026-12-28T00:00:00Z');
      await work();
      expect(pushed(kept)).toEqual(['manager', 'owner', 'worker']);
      for (const id of [over, seen]) {
        expect(pushed(id)).toEqual(['manager', 'worker']);
        expect((await rows(id, 'PUSH')).filter((n) => n.status === 'SKIPPED')).toMatchObject([
          { userId: owner.userId, error: 'ALERT_OVER' },
        ]);
      }
    });

    it('someone who left meanwhile gets nothing', async () => {
      const leaver = await guest('leaver');
      await quiet(leaver, night);
      const alertId = await lowFeed();
      expect(await told(alertId, 'PUSH', 'QUEUED')).toEqual(['leaver']);
      await world.admin.farmAccess.deleteMany({ where: { membership: { userId: leaver.userId } } });
      world.clock.set('2026-12-28T00:00:00Z');
      await work();
      expect(pushed(alertId)).not.toContain('leaver');
      expect((await rows(alertId, 'PUSH')).find((n) => n.userId === leaver.userId)).toMatchObject({
        status: 'SKIPPED',
        error: 'NO_ACCESS',
      });
    });

    it('each person switches channels and types, for themselves', async () => {
      const get = async (person = owner) =>
        (await call('get', '/notification-preferences', person).expect(200)).body.data as Body & {
          types: Body[];
        };
      const start = await get();
      expect(start).toMatchObject({ push: true, sms: true, smsEnabled: true, quietHours: null });
      expect(start.types).toHaveLength(11);
      expect(start.types.every((t) => t['push'] && t['sms'])).toBe(true);
      expect((await get(accountant)).types.map((t) => t['type'])).not.toContain('NOTIFIABLE_DISEASE');

      const off = { type: 'FEED_DEVIATION', push: false, sms: false };
      const res = await prefer(owner, { types: [off] });
      expect(res.body.data.types).toContainEqual(off);
      expect(await get()).toEqual(res.body.data);
      expect(await get(manager)).toMatchObject({ push: true, sms: true });
      await prefer(manager, { sms: false });
      await prefer(worker, { push: false });

      const feed = await lowFeed();
      expect(pushed(feed)).toEqual(['manager']);
      expect(await told(feed, 'SMS')).toEqual(['worker']);
      expect(await told(feed, 'IN_APP')).toEqual(['manager', 'owner', 'worker']);
      const critical = await spike();
      expect(pushed(critical)).toEqual(['manager', 'owner', 'vet']);
      expect(await told(critical, 'SMS')).toEqual(['owner', 'vet', 'worker']);

      await prefer(owner, {});
      expect(await get()).toEqual(start);
    });

    it.each([
      {},
      { push: true },
      { push: true, sms: 'yes' },
      { push: true, sms: true, types: [{ type: 'OTHER', push: true, sms: true }] },
      { push: true, sms: true, types: [{ type: 'EXPIRY', push: true }] },
      {
        push: true,
        sms: true,
        types: [
          { type: 'EXPIRY', push: true, sms: true },
          { type: 'EXPIRY', push: false, sms: true },
        ],
      },
      { push: true, sms: true, quietHours: night },
    ])('refuses %j', async (body) => {
      await call('put', '/notification-preferences').send(body).expect(400);
    });
  });

  describe('push tokens (FR-NOT-01)', () => {
    it('one token belongs to the device that sent it last', async () => {
      await register(manager, tokenOf(owner));
      await register(manager, tokenOf(owner));
      const alertId = await spike();
      const got = await world.admin.device.findMany({ where: { pushToken: tokenOf(owner) } });
      expect(got).toMatchObject([{ userId: manager.userId, platform: 'ANDROID' }]);
      expect(await told(alertId, 'PUSH')).toEqual(['manager', 'vet', 'worker']);
    });

    it('a device that was signed out gets nothing', async () => {
      const lost = await guest('lost');
      expect(pushed(await spike())).toContain('lost');
      await world.call(lost, 'delete', `/me/devices/${lost.deviceId}`).expect(204);
      const alertId = await spike();
      expect(pushed(alertId)).not.toContain('lost');
      expect(await told(alertId, 'SMS')).toContain('lost');
    });

    it('a token Firebase no longer knows is forgotten', async () => {
      world.pushes.failNext(tokenOf(owner), new IntegrationError('fcm', TOKEN_GONE, false));
      const alertId = await spike();
      expect(pushed(alertId)).toEqual(['manager', 'vet', 'worker']);
      expect((await rows(alertId, 'PUSH')).find((n) => n.userId === owner.userId)).toMatchObject({
        status: 'FAILED',
        error: TOKEN_GONE,
        attempts: 1,
      });
      expect(await world.admin.device.count({ where: { pushToken: tokenOf(owner) } })).toBe(0);
    });

    it.each([
      {},
      { token: '', platform: 'WEB' },
      { token: 'a b', platform: 'WEB' },
      { token: 'a', platform: 'IOS' },
    ])('refuses %j', async (body) => {
      await world.call(owner, 'post', '/me/push-tokens').send(body).expect(400);
    });

    it('needs a login', () =>
      world.post('/me/push-tokens').send({ token: 'a', platform: 'WEB' }).expect(401));
  });

  describe('failures and the SMS quota (FR-NOT-03)', () => {
    const down = new IntegrationError('sms', 'HTTP_503', true);
    const only = async (person: Phone): Promise<void> => {
      for (const other of [owner, manager, worker, vet]) {
        if (other !== person) await prefer(other, { push: false, sms: false });
      }
      await prefer(person, { push: false });
    };
    const again = async (alertId: string): Promise<unknown> => {
      const [sms] = await rows(alertId, 'SMS');
      const job = { tenantId: owner.tenantId, notificationId: sms?.id ?? '' };
      return world
        .service(JobRegistry)
        .run('notify-sms', job)
        .catch((error: unknown) => error);
    };

    it('tries again after a failure, and pays once', async () => {
      await only(owner);
      world.sms.failNext(down);
      const id = await newBatch();
      await record(id, { mortality: 12 });
      expect(await settle()).toEqual([down]);
      const alertId = await alertOf(id);
      const [failed] = await rows(alertId, 'SMS');
      expect(failed).toMatchObject({ status: 'QUEUED', attempts: 1, error: 'HTTP_503', segments: 1 });
      expect(await again(alertId)).toBeUndefined();
      const [sent] = await rows(alertId, 'SMS');
      expect(sent).toMatchObject({ status: 'SENT', error: null, segments: 1 });
      expect(sent?.providerId).toMatch(/^fake-/);
      expect(await usage()).toEqual({
        month: '2026-12',
        enabled: true,
        segmentsSent: 1,
        quota: null,
        messages: expect.objectContaining({ queued: 0 }) as unknown,
      });
      const before = smsCount();
      expect(await again(alertId)).toBeUndefined();
      expect(smsCount()).toBe(before);
    });

    it('gives up after five tries, or at once when it is no use, and gives the parts back', async () => {
      await only(owner);
      world.sms.failNext(new IntegrationError('sms', 'HTTP_400', false));
      const useless = await spike();
      expect(await rows(useless, 'SMS')).toMatchObject([
        { status: 'FAILED', attempts: 1, error: 'HTTP_400' },
      ]);

      const id = await newBatch();
      await record(id, { mortality: 12 });
      for (let i = 0; i < 5; i += 1) world.sms.failNext(i === 0 ? new Error('text of a provider') : down);
      expect(await settle()).toHaveLength(1);
      const alertId = await alertOf(id);
      expect(await rows(alertId, 'SMS')).toMatchObject([{ status: 'QUEUED', error: 'UNKNOWN' }]);
      for (let i = 0; i < 3; i += 1) expect(await again(alertId)).toBe(down);
      expect(await again(alertId)).toBeUndefined();
      expect(await rows(alertId, 'SMS')).toMatchObject([
        { status: 'FAILED', attempts: 5, error: 'HTTP_503', segments: null },
      ]);
      expect(await usage()).toMatchObject({ segmentsSent: 0 });
    });

    it('a try that is no longer needed gives its parts back', async () => {
      await only(owner);
      world.sms.failNext(down);
      const id = await newBatch();
      await record(id, { mortality: 12 });
      await settle();
      expect(await usage()).toMatchObject({ segmentsSent: 1 });
      const alertId = await alertOf(id);
      await call('post', `/alerts/${alertId}/resolve`).send({}).expect(200);
      expect(await again(alertId)).toBeUndefined();
      expect(await rows(alertId, 'SMS')).toMatchObject([{ status: 'SKIPPED', error: 'ALERT_OVER' }]);
      expect(await usage()).toMatchObject({ segmentsSent: 0 });
    });

    it('over the quota no SMS goes out, everything else does', async () => {
      await world.admin.smsUsage.create({
        data: { id: uuid7(), tenantId: owner.tenantId, month: '2026-12', segmentsSent: 8, quota: 10 },
      });
      const before = smsCount();
      const alertId = await spike();
      expect(smsCount()).toBe(before + 2);
      expect(pushed(alertId)).toEqual(['manager', 'owner', 'vet', 'worker']);
      expect((await rows(alertId, 'SMS')).filter((n) => n.error === 'QUOTA')).toHaveLength(2);
      expect(await usage()).toMatchObject({ segmentsSent: 10, quota: 10 });
    });

    it('the use of SMS is for the owner, by month', async () => {
      for (const person of [manager, worker, accountant]) await call('get', '/sms-usage', person).expect(403);
      await world.call(stranger, 'get', '/sms-usage', owner.tenantId).expect(403);
      expect((await call('get', '/sms-usage?month=2026-11').expect(200)).body.data).toEqual({
        month: '2026-11',
        enabled: true,
        segmentsSent: 0,
        quota: null,
        messages: { sent: 0, queued: 0, failed: 0, skipped: 0 },
      });
      await call('get', '/sms-usage?month=2026-13').expect(400);
    });
  });

  describe('the list in the app', () => {
    it('is in the language of the reader, in pages, and is marked as read', async () => {
      // Made at the same time as others: start with none.
      await world.admin.notification.deleteMany();
      const first = await spike();
      const second = await lowFeed();
      const page = await call('get', '/notifications?limit=1').expect(200);
      expect(page.body.data).toMatchObject([
        {
          alertId: second,
          farmId,
          type: 'FEED_DEVIATION',
          severity: 'WARNING',
          reason: 'RAISED',
          body: 'শেড: গতকাল খাবার ৬০ কেজি, লক্ষ্য ৯৪ কেজি। দেখুন।',
          readAt: null,
        },
      ]);
      const next = await list(owner, `limit=1&cursor=${page.body.meta.nextCursor}`);
      expect(next).toMatchObject([{ alertId: first, title: 'মৃত্যুহার বৃদ্ধি' }]);

      await world.call(owner, 'patch', '/me').send({ language: 'en' }).expect(200);
      expect(await list(owner, 'limit=1')).toMatchObject([{ title: 'Feed off target' }]);
      await world.call(owner, 'patch', '/me').send({ language: 'bn' }).expect(200);

      const read = async (body: Body, person = owner) =>
        (await call('post', '/notifications/read', person).send(body).expect(200)).body.data as Body;
      const ids = [next[0]?.['id']];
      expect(await read({ ids })).toEqual({ unread: 1 });
      expect(await read({ ids })).toEqual({ unread: 1 });
      expect((await list(owner, 'unread=true')).map((n) => n['alertId'])).toEqual([second]);
      // Those of others stay as they are.
      const unread = (await list(manager, 'unread=true')).length;
      expect(await read({ ids: [(await list())[0]?.['id']] }, manager)).toEqual({ unread });
      expect((await list())[0]).toMatchObject({ readAt: null });
      expect(await read({ all: true })).toEqual({ unread: 0 });
    });

    it('shows nothing the reader may no longer see', async () => {
      const helper = await guest('helper');
      const id = await newBatch();
      await call('post', `/batches/${id}/health-events`)
        .send({ type: 'DISEASE', eventDate: TODAY, symptomIds: [symptom] })
        .expect(201);
      await settle();
      const alertId = await alertOf(id);
      expect(await list(helper, 'limit=200')).toMatchObject([{ alertId }]);
      await world.admin.farmAccess.deleteMany({ where: { membership: { userId: helper.userId } } });
      expect(await list(helper, 'limit=200')).toEqual([]);
      expect(await list(accountant)).toEqual([]);
      await world.call(stranger, 'get', '/notifications', owner.tenantId).expect(403);
    });

    it.each([{}, { ids: [] }, { ids: ['x'] }, { all: false }, { all: true, ids: [symptom] }])(
      'refuses to mark %j',
      async (body) => {
        await call('post', '/notifications/read').send(body).expect(400);
      },
    );

    it('keeps them for 90 days', async () => {
      const alertId = await spike();
      const cleanup = () => world.service(JobRegistry).run('cleanup', {});
      world.clock.advance(89 * DAY);
      await cleanup();
      expect(await rows(alertId)).toHaveLength(12);
      world.clock.advance(DAY + MINUTE);
      await cleanup();
      expect(await rows(alertId)).toEqual([]);
      expect(await world.admin.alert.count({ where: { id: alertId } })).toBe(1);
    });
  });

  describe('a critical alert nobody reacts to (FR-ALT-05)', () => {
    const act = (alertId: string, action: string, body: Body = {}) =>
      call('post', `/alerts/${alertId}/${action}`, worker).send(body).expect(200);
    const escalated = async (alertId: string) =>
      (await rows(alertId, 'PUSH'))
        .filter((n) => n.reason === 'ESCALATED')
        .map((n) => who(n.userId))
        .sort();
    const view = async (alertId: string): Promise<Body> =>
      (await call('get', `/alerts/${alertId}`).expect(200)).body.data as Body;

    it('goes to the owner and the manager after two hours, once', async () => {
      const alertId = await spike();
      expect(await view(alertId)).toMatchObject({ escalatedAt: null });
      world.clock.advance(2 * HOUR - 10_000);
      await work();
      expect(await escalated(alertId)).toEqual([]);
      world.clock.advance(10_000);
      await work();
      expect(await escalated(alertId)).toEqual(['manager', 'owner']);
      expect(world.sms.lastTo(owner.mobile)?.text).toBe(
        'সতর্ক! মদিনা পোল্ট্রি শেড: মৃত্যুহার বৃদ্ধি। কেউ সাড়া দেয়নি। এখনই অ্যাপ দেখুন।',
      );
      const { escalatedAt, status } = await view(alertId);
      expect(status).toBe('OPEN');
      expect(escalatedAt).toEqual(expect.any(String));
      const synced = (await world.pull(owner, undefined, 500)).changes.find((c) => c.id === alertId);
      expect(synced?.row).toMatchObject({ escalatedAt });

      await world
        .service(JobRegistry)
        .run('alert-eval', { kind: 'ESCALATE', tenantId: owner.tenantId, alertId });
      world.clock.advance(5 * HOUR);
      await work();
      expect(await escalated(alertId)).toEqual(['manager', 'owner']);
    });

    it('not when somebody has seen or resolved it, or when it is a warning', async () => {
      const [seen, done, warning] = [await spike(), await spike(), await lowFeed()];
      await act(seen, 'acknowledge');
      await call('post', `/alerts/${done}/resolve`).send({}).expect(200);
      world.clock.advance(3 * HOUR);
      await work();
      for (const id of [seen, done, warning]) expect(await escalated(id)).toEqual([]);
    });

    it('a snooze puts it off: two hours after its end, also when the snooze is made shorter', async () => {
      const alertId = await spike();
      const until = (hours: number) => new Date(world.clock.now().getTime() + hours * HOUR).toISOString();
      await act(alertId, 'snooze', { until: until(48) });
      world.clock.advance(MINUTE);
      await act(alertId, 'snooze', { until: until(3) });
      world.clock.advance(4 * HOUR);
      await work();
      expect(await escalated(alertId)).toEqual([]);
      world.clock.advance(HOUR);
      await work();
      expect(await escalated(alertId)).toEqual(['manager', 'owner']);
      world.clock.advance(50 * HOUR);
      await work();
      expect(await escalated(alertId)).toEqual(['manager', 'owner']);
    });
  });
});
