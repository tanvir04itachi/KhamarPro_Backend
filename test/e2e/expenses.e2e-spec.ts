import { JobRegistry } from '../../src/infrastructure/queue';
import { uuid7 } from '../../src/shared';
import { runJobs } from '../helpers/jobs';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/** B29 expenses and how common costs are shared (APIEndpoint §16; FR-FIN-01, -02, FR-DLY-13; M-87, W-43). */
describe('Expenses (B29) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let accountant: Phone;
  let worker: Phone;
  let stranger: Phone;
  let sharedFarm: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch' | 'put', path: string) =>
    world.call(who, method, path, who === stranger ? stranger.tenantId : owner.tenantId);
  const read = async <T = Body>(path: string, who = owner): Promise<T> =>
    (await as(who, 'get', path).expect(200)).body.data as T;
  const newFarm = async (): Promise<string> => (await world.create(owner, '/farms', FARM)).id;
  const spend = (body: Body, who = owner) =>
    as(who, 'post', '/expenses').send({
      category: 'ELECTRICITY',
      amount: '3100.00',
      expenseDate: TODAY,
      paymentMethod: 'CASH',
      ...body,
    });
  const spent = async (body: Body, who = owner): Promise<Saved> =>
    (await spend(body, who).expect(201)).body.data as Saved;
  const cancel = (id: string, who = owner) =>
    as(who, 'post', `/expenses/${id}/cancel`).send({ reason: 'ভুল লেখা' });
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details?: Body[] };
    return { code, ...details?.[0] };
  };
  const financeOf = async (batchId: string): Promise<Body> =>
    (await read<{ finance: Body }>(`/batches/${batchId}/kpis`)).finance;
  const sharesOf = async (id: string) =>
    Object.fromEntries<unknown>(
      (await read<{ shares: Body[] }>(`/expenses/${id}`)).shares.map((s) => [
        String(s['batchId']),
        s['amount'],
      ]),
    );
  const work = () => runJobs(world, 'expense-allocation');
  const night = async (): Promise<void> => {
    const slot = world.clock.now().toISOString();
    await world.service(JobRegistry).run('expense-allocation', { kind: 'ALL_TENANTS', slot });
    await work();
  };
  /** What is stored for the devices and the lists is the same as what is worked out. */
  const expectStored = async (batchId: string): Promise<void> => {
    const stored = await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId } });
    expect(stored.costToDate.toFixed(2)).toBe((await financeOf(batchId))['costToDate']);
  };

  beforeAll(async () => {
    world = await SyncWorld.start({ ACCESS_TOKEN_TTL_SEC: '9999999', REFRESH_TOKEN_TTL_DAYS: '90' });
    [owner, manager, accountant] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [worker, stranger] = [await world.signUp(), await world.signUp()];
    sharedFarm = await newFarm();
    await world.join(owner, manager, 'MANAGER', [sharedFarm]);
    await world.join(owner, accountant, 'ACCOUNTANT', [sharedFarm]);
    await world.join(owner, worker, 'WORKER', [sharedFarm]);
  }, 120_000);

  afterAll(() => world?.stop());
  afterEach(() => world.clock.set(NOW));

  describe('a cost of one batch (FR-FIN-01)', () => {
    it('is in its figures at once, and out again when it is cancelled', async () => {
      const { id: batchId } = await world.batch(owner, sharedFarm);
      const body = { id: uuid7(), farmId: sharedFarm, batchId, category: 'LABOUR', amount: '4500.5' };
      const entered = await spent({ ...body, reference: ' V-12 ', notes: '' }, manager);
      // A manager without the permission for money does not get it back (AC-12).
      for (const field of ['amount', 'notShared']) expect(entered).not.toHaveProperty(field);
      const saved = await read<Saved>(`/expenses/${body.id}`);
      expect(saved).toMatchObject({
        id: body.id,
        batchId,
        amount: '4500.50',
        allocationRule: 'DIRECT',
        periodFrom: null,
        reference: 'V-12',
        notes: null,
        shares: [],
        notShared: '0.00',
        cancelledAt: null,
        createdBy: manager.userId,
      });
      expect(await financeOf(batchId)).toMatchObject({
        expenseCost: '4500.50',
        overheadCost: '0.00',
        costToDate: '44500.50',
      });
      await expectStored(batchId);
      // Sent again: the same one. With another amount: not.
      expect(await spent({ ...body, reference: 'V-12' }, manager)).toEqual(entered);
      expect(errorOf(await spend({ ...body, amount: '1' }, manager).expect(409))).toMatchObject({
        code: 'DUPLICATE_CLIENT_ID',
      });
      await cancel(saved.id, manager).expect(403);
      const cancelled = (await cancel(saved.id, accountant).expect(200)).body.data as Body;
      expect(cancelled).toMatchObject({
        cancelReason: 'ভুল লেখা',
        cancelledBy: accountant.userId,
        version: 2,
      });
      expect((await cancel(saved.id).expect(200)).body.data).toEqual(cancelled);
      expect(await financeOf(batchId)).toMatchObject({ expenseCost: '0.00', costToDate: '40000.00' });
      await expectStored(batchId);
    });

    it('may come after the batch was closed', async () => {
      const farmId = await newFarm();
      const { id: batchId } = await world.batch(owner, farmId);
      await as(owner, 'post', `/batches/${batchId}/close`)
        .send({ lost: 1000, reason: 'বিক্রি লেখা হয়নি' })
        .expect(200);
      await spent({ farmId, batchId, category: 'TRANSPORT', amount: '700' });
      expect(await financeOf(batchId)).toMatchObject({ costToDate: '40700.00' });
      await expectStored(batchId);
    });
  });

  describe('a cost of the whole farm (FR-FIN-02)', () => {
    it('is shared by population-days up to today, and again when animals die', async () => {
      const farmId = await newFarm();
      const { id: a } = await world.batch(owner, farmId);
      const { id: b } = await world.batch(owner, farmId, { initialQty: 500 });
      const saved = await spent({ farmId });
      // 28 of the 31 days of December have begun: 2800, two thirds of it for the larger batch.
      expect(saved).toMatchObject({
        batchId: null,
        allocationRule: 'POP_DAYS',
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        notShared: '300.00',
      });
      expect(await sharesOf(saved.id)).toEqual({ [a]: '1866.67', [b]: '933.33' });
      expect(await financeOf(a)).toMatchObject({ overheadCost: '1866.67', costToDate: '41866.67' });
      await expectStored(a);
      await expectStored(b);

      await work();
      await as(owner, 'post', `/batches/${a}/daily-records`)
        .send({ recordDate: '2026-12-27', mortality: 500 })
        .expect(201);
      expect(await work()).toBe(1);
      // a: 18 days of 1000 and one of 500; b: 19 days of 500.
      expect(await sharesOf(saved.id)).toEqual({ [a]: '1850.00', [b]: '950.00' });
      await expectStored(a);
      await expectStored(b);
      // Nothing is different now, so nothing is written.
      const rows = () => world.admin.expenseAllocation.findMany({ where: { expenseId: saved.id } });
      const before = await rows();
      await night();
      expect(await rows()).toEqual(before);

      await cancel(saved.id).expect(200);
      expect(await sharesOf(saved.id)).toEqual({});
      for (const id of [a, b]) {
        expect(await financeOf(id)).toMatchObject({ overheadCost: '0.00' });
        await expectStored(id);
      }
    });

    it('shows how it would be shared without saving anything', async () => {
      const farmId = await newFarm();
      const { id: batchId } = await world.batch(owner, farmId);
      const cost = { farmId, category: 'LABOUR', amount: '3100', expenseDate: TODAY };
      const preview = (body: Body) => as(owner, 'post', '/expenses/preview').send({ ...cost, ...body });
      const shown = (await preview({}).expect(200)).body.data as Body;
      expect(shown).toMatchObject({
        allocationRule: 'POP_DAYS',
        shares: [{ batchId, amount: '2800.00' }],
        notShared: '300.00',
      });
      expect(await world.admin.expense.count({ where: { farmId } })).toBe(0);
      const saved = await spent(cost);
      expect({ shares: saved['shares'], notShared: saved['notShared'] }).toEqual({
        shares: shown['shares'],
        notShared: shown['notShared'],
      });
      expect((await preview({ batchId }).expect(200)).body.data).toMatchObject({
        allocationRule: 'DIRECT',
        shares: [],
        notShared: '0.00',
      });
      expect(
        (await preview({ periodFrom: '2027-01-01', periodTo: '2027-01-31' }).expect(200)).body.data,
      ).toMatchObject({ shares: [], notShared: '3100.00' });
    });

    it('a lease goes on day by day, and the empty days are nobody’s', async () => {
      const farmId = await newFarm();
      const { id: batchId, unitId } = await world.batch(owner, farmId);
      await world.batch(owner, farmId);
      const lease = await spent({
        farmId,
        unitId,
        category: 'LEASE',
        amount: '36500',
        periodFrom: '2026-01-01',
        periodTo: '2026-12-31',
      });
      // The batch of the other shed has no part in it. 19 days at 100.
      expect(lease).toMatchObject({ allocationRule: 'DAYS', unitId, notShared: '34600.00' });
      expect(await sharesOf(lease.id)).toEqual({ [batchId]: '1900.00' });
      world.clock.set('2026-12-29T22:00:00Z');
      await night();
      expect(await sharesOf(lease.id)).toEqual({ [batchId]: '2100.00' });
      await expectStored(batchId);
      // Three days without the worker, and the year is over.
      world.clock.set('2027-01-02T22:00:00Z');
      await night();
      expect(await sharesOf(lease.id)).toEqual({ [batchId]: '2200.00' });
      await expectStored(batchId);
    });

    it('by area when it is asked for', async () => {
      const farmId = await newFarm();
      const [{ id: a }, { id: b }] = [await world.batch(owner, farmId), await world.batch(owner, farmId)];
      const saved = await spent({
        farmId,
        amount: '280',
        allocationRule: 'AREA',
        periodFrom: '2026-12-01',
        periodTo: '2026-12-28',
      });
      expect(await sharesOf(saved.id)).toEqual({ [a]: '140.00', [b]: '140.00' });
    });

    it('lets a new batch carry its part from the day it comes', async () => {
      const farmId = await newFarm();
      const saved = await spent({ farmId, periodFrom: '2026-12-01', periodTo: '2026-12-28', amount: '280' });
      expect(saved).toMatchObject({ shares: [], notShared: '280.00' });
      const { id: batchId } = await world.batch(owner, farmId);
      await work();
      expect(await sharesOf(saved.id)).toEqual({ [batchId]: '280.00' });
      await expectStored(batchId);
    });
  });

  it('brings the fuel of a power cut into the costs of the batches (FR-DLY-13)', async () => {
    const farmId = await newFarm();
    const [{ id: a }, { id: b }] = [
      await world.batch(owner, farmId),
      await world.batch(owner, farmId, { initialQty: 500 }),
    ];
    const outage = await world.create(owner, `/farms/${farmId}/power-outages`, {
      startAt: '2026-12-27T05:00:00Z',
      endAt: '2026-12-27T08:00:00Z',
      generatorMinutes: 170,
      fuelCost: '440',
    });
    const fuel = async (): Promise<unknown[]> => {
      await work();
      await expectStored(a);
      await expectStored(b);
      return [(await financeOf(a))['overheadCost'], (await financeOf(b))['overheadCost']];
    };
    expect(await fuel()).toEqual(['293.33', '146.67']);
    const edit = (version: number, fuelCost: string | null) =>
      as(owner, 'patch', `/power-outages/${outage.id}`).send({ version, fuelCost }).expect(200);
    await edit(1, '300');
    expect(await fuel()).toEqual(['200.00', '100.00']);
    await as(owner, 'post', `/batches/${a}/daily-records`)
      .send({ recordDate: '2026-12-26', mortality: 500 })
      .expect(201);
    expect(await fuel()).toEqual(['150.00', '150.00']);
    await edit(2, null);
    expect(await fuel()).toEqual(['0.00', '0.00']);
  });

  it('lets the owner choose the rule of a category, for new costs only', async () => {
    const farmId = await newFarm();
    const choose = (rule: string | null, who = owner) =>
      as(who, 'put', '/allocation-rules').send({ rules: [{ category: 'WATER', rule }] });
    const ruleOfWater = async () =>
      (await read<Body[]>('/allocation-rules')).find((r) => r['category'] === 'WATER');
    expect(await read<Body[]>('/allocation-rules', accountant)).toHaveLength(17);
    expect(await ruleOfWater()).toEqual({ category: 'WATER', rule: 'POP_DAYS', isDefault: true });
    const body = { id: uuid7(), farmId, category: 'WATER' };
    const before = await spent(body);
    await choose('AREA', manager).expect(403);
    await choose('AREA', accountant).expect(403);
    await choose('DIRECT').expect(400);
    await choose('AREA').expect(200);
    expect(await ruleOfWater()).toEqual({ category: 'WATER', rule: 'AREA', isDefault: false });
    expect(await spent({ farmId, category: 'WATER' })).toMatchObject({ allocationRule: 'AREA' });
    // Sent again after the choice: still the first one.
    expect(await spent(body)).toEqual(before);
    await choose(null).expect(200);
    expect(await ruleOfWater()).toMatchObject({ rule: 'POP_DAYS', isDefault: true });
  });

  it('lists them by farm, batch, category, kind and day, page by page', async () => {
    const farmId = await newFarm();
    const { id: batchId } = await world.batch(owner, farmId);
    const direct = await spent({ farmId, batchId, category: 'REPAIR', expenseDate: '2026-12-20' });
    const shared = await spent({ farmId, category: 'WATER', expenseDate: '2026-12-21' });
    const early = await spent({
      farmId,
      expenseDate: '2026-11-02',
      periodFrom: '2026-11-01',
      periodTo: '2026-11-30',
    });
    const ids = async (query: string): Promise<string[]> =>
      (await read<Saved[]>(`/expenses?farmId=${farmId}${query}`)).map((e) => e.id);
    expect(await ids('')).toEqual([shared.id, direct.id, early.id]);
    expect(await ids(`&batchId=${batchId}`)).toEqual([shared.id, direct.id]);
    expect(await ids('&shared=true')).toEqual([shared.id, early.id]);
    expect(await ids('&shared=false')).toEqual([direct.id]);
    expect(await ids('&category=WATER')).toEqual([shared.id]);
    expect(await ids('&from=2026-12-01&to=2026-12-20')).toEqual([direct.id]);
    const first = (await as(owner, 'get', `/expenses?farmId=${farmId}&limit=2`).expect(200)).body as {
      data: Saved[];
      meta: { nextCursor: string };
    };
    expect(first.data.map((e) => e.id)).toEqual([shared.id, direct.id]);
    expect(await ids(`&limit=2&cursor=${first.meta.nextCursor}`)).toEqual([early.id]);
    await as(owner, 'get', '/expenses?shared=maybe').expect(400);
  });

  describe('who and what', () => {
    it.each([
      [{ amount: '0' }, 'amount'],
      [{ amount: 12 }, 'amount'],
      [{ category: 'CANDY' }, 'category'],
      [{ expenseDate: '2026-12-29' }, 'expenseDate'],
      [{ paymentMethod: 'DEALER_OFFSET' }, 'paymentMethod'],
      [{ paymentMethod: undefined }, 'paymentMethod'],
      [{ allocationRule: 'DIRECT' }, 'allocationRule'],
      [{ periodFrom: '2026-12-01' }, 'periodTo'],
      [{ batchId: uuid7() }, 'batchId'],
      [{ unitId: uuid7() }, 'unitId'],
    ])('refuses %j', async (over, field) => {
      expect(errorOf(await spend({ farmId: sharedFarm, ...over }).expect(400))).toMatchObject({ field });
    });

    it('refuses the batch or the shed of another farm', async () => {
      const farmId = await newFarm();
      const { id: batchId, unitId } = await world.batch(owner, farmId);
      const problem = async (over: Body) => errorOf(await spend({ farmId: sharedFarm, ...over }).expect(400));
      expect(await problem({ batchId })).toMatchObject({ field: 'batchId', issue: 'notFound' });
      expect(await problem({ unitId })).toMatchObject({ field: 'unitId', issue: 'notFound' });
    });

    it('keeps it to the farms of a member, and from workers and other tenants', async () => {
      const farmId = await newFarm();
      const own = await spent({ farmId: sharedFarm });
      const other = await spent({ farmId });
      for (const who of [manager, accountant]) {
        await as(who, 'get', `/expenses/${own.id}`).expect(200);
        await as(who, 'get', `/expenses/${other.id}`).expect(404);
        await spend({ farmId }, who).expect(404);
        const seen = await read<Saved[]>('/expenses?limit=100', who);
        expect(seen.map((e) => e.id)).not.toContain(other.id);
      }
      await cancel(other.id, accountant).expect(404);
      for (const path of ['/expenses', `/expenses/${own.id}`, '/allocation-rules']) {
        await as(worker, 'get', path).expect(403);
      }
      await spend({ farmId: sharedFarm }, worker).expect(403);
      await as(stranger, 'get', `/expenses/${own.id}`).expect(404);
      await cancel(own.id, stranger).expect(404);
      expect(await read('/expenses', stranger)).toEqual([]);
      await world.call(stranger, 'get', '/expenses', owner.tenantId).expect(403);
    });
  });

  describe('on a phone (SyncProtocol §3)', () => {
    const feed = async (who: Phone): Promise<Body[]> => {
      const rows: Body[] = [];
      let since: string | undefined;
      for (;;) {
        const page = await world.pull(who, since, 500);
        rows.push(...page.changes.filter((c) => c.entity === 'expense').map((c) => ({ ...c })));
        if (!page.hasMore) return rows;
        since = page.nextToken;
      }
    };

    it('goes up, comes down, and can only be cancelled', async () => {
      const id = uuid7();
      const { id: batchId } = await world.batch(owner, sharedFarm);
      const payload = {
        farmId: sharedFarm,
        category: 'LITTER',
        amount: '900',
        expenseDate: TODAY,
        paymentMethod: 'BKASH',
      };
      const insert = op(owner.tenantId, 'expense', 'INSERT', id, { ...payload, batchId });
      expect(await world.one(manager, insert)).toMatchObject({
        status: 'APPLIED',
        serverRow: { id, allocationRule: 'DIRECT' },
      });
      expect(await world.one(manager, insert)).toMatchObject({ status: 'DUPLICATE' });
      const act = (body: Body, who = accountant) =>
        world.one(who, op(owner.tenantId, 'expense', 'ACTION', id, body));
      expect(await act({ action: 'CANCEL', reason: 'x' }, manager)).toMatchObject({
        status: 'REJECTED',
        error: { code: 'FORBIDDEN_ROLE' },
      });
      expect(await act({ action: 'CHANGE' })).toMatchObject({
        error: { details: [{ issue: 'notSupported' }] },
      });
      expect(await act({ action: 'CANCEL', reason: 'দুইবার লেখা' })).toMatchObject({ status: 'APPLIED' });
      const row = (await feed(accountant)).find((c) => c['id'] === id)?.['row'] as Body;
      expect(row).toMatchObject({ id, batchId, amount: '900.00', cancelReason: 'দুইবার লেখা', version: 2 });
      expect(JSON.stringify(await feed(manager))).not.toContain('"amount"');
      expect(row).not.toHaveProperty('shares');
      expect(await feed(worker)).toEqual([]);
    });

    it('waits for a batch that is still on its way', async () => {
      const payload = { category: 'LITTER', amount: '900', expenseDate: TODAY, paymentMethod: 'CASH' };
      const insert = { ...payload, farmId: sharedFarm, batchId: uuid7() };
      expect(
        await world.one(manager, op(owner.tenantId, 'expense', 'INSERT', uuid7(), insert)),
      ).toMatchObject({
        status: 'REJECTED',
        error: { code: 'PARENT_MISSING' },
      });
    });
  });
});
