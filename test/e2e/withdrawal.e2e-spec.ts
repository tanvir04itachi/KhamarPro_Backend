import { uuid7 } from '../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/** B24 withdrawal periods (APIEndpoint §14; FR-HLT-07, FR-HLT-18, TV-05). Today is 28 December. */
describe('Withdrawal periods (B24) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;
  let otherFarmId: string;
  /** 7 days, approved by an expert. */
  let approved: string;
  /** 5 days, approved by nobody. */
  let unapproved: string;

  const newProduct = async (name: string, withdrawalDays: number, verified: boolean): Promise<string> => {
    const by = verified ? { verifiedBy: owner.userId, verifiedAt: new Date(NOW) } : {};
    const data = { id: uuid7(), type: 'MEDICINE' as const, name, withdrawalDays };
    return (await world.admin.product.create({ data: { ...data, withdrawalVerified: verified, ...by } })).id;
  };
  const newItem = async (body: Body = {}): Promise<string> =>
    (
      await world.create(owner, '/inventory/items', {
        name: 'টাইলোসিন',
        category: 'MEDICINE',
        unit: 'PIECE',
        ...body,
      })
    ).id;
  const treated = (over: Body = {}): Body => ({ type: 'TREATMENT', eventDate: '2026-12-25', ...over });
  const give = (batchId: string, body: Body, who = worker) =>
    world.call(who, 'post', `/batches/${batchId}/health-events`, owner.tenantId).send(body);
  const gave = async (batchId: string, body: Body, who = worker): Promise<Saved> =>
    (await give(batchId, body, who).expect(201)).body.data as Saved;
  const cancel = (id: string) =>
    world
      .call(owner, 'post', `/health-events/${id}/cancel`, owner.tenantId)
      .send({ reason: 'ভুল' })
      .expect(200);
  const ask = (batchId: string, query = '', who = owner, tenantId = owner.tenantId) =>
    world.call(who, 'get', `/batches/${batchId}/withdrawal-status${query}`, tenantId);
  const status = async (batchId: string, query = '', who = owner): Promise<Body> =>
    (await ask(batchId, query, who).expect(200)).body.data as Body;
  const blockedUntil = async (batchId: string): Promise<unknown> => {
    const path = `/batches/${batchId}/kpis`;
    const shown = (await world.call(owner, 'get', path, owner.tenantId).expect(200)).body.data as Body;
    const stored = await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId } });
    const day = stored.withdrawalBlockedUntil?.toISOString().slice(0, 10) ?? null;
    expect(shown['withdrawalBlockedUntil']).toBe(day);
    return day;
  };
  const FREE = {
    blocked: false,
    blockedUntil: null,
    needsVetConfirmation: false,
    unverifiedUntil: null,
    verified: true,
    products: [],
  };

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, worker] = [await world.signUp(), await world.signUp()];
    [accountant, stranger] = [await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarmId = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
    approved = await newProduct('Approved medicine', 7, true);
    unapproved = await newProduct('Unapproved medicine', 5, false);
  }, 180_000);

  afterAll(() => world?.stop());

  it('blocks up to the last day of an approved medicine (TV-05)', async () => {
    const { id } = await world.batch(owner, farmId);
    expect(await status(id)).toEqual({ batchId: id, date: TODAY, ...FREE });
    const event = await gave(id, treated({ productId: approved, durationDays: 2 }));
    const withdrawal = {
      withdrawalDays: 7,
      withdrawalUntil: '2027-01-03',
      withdrawalVerified: true,
    };
    expect(event).toMatchObject({ productName: 'Approved medicine', ...withdrawal });
    expect(await status(id, '', worker)).toEqual({
      ...FREE,
      batchId: id,
      date: TODAY,
      blocked: true,
      blockedUntil: '2027-01-03',
      products: [
        {
          healthEventId: event.id,
          type: 'TREATMENT',
          eventDate: '2026-12-25',
          durationDays: 2,
          productId: approved,
          itemId: null,
          productName: 'Approved medicine',
          ...withdrawal,
        },
      ],
    });
    expect(await status(id, '?date=2027-01-03')).toMatchObject({ blocked: true });
    expect(await status(id, '?date=2027-01-04', accountant)).toMatchObject(FREE);
    expect(await status(id, '?date=2026-12-24')).toMatchObject(FREE);
    expect(await blockedUntil(id)).toBe('2027-01-03');
  });

  it('asks for a vet when nobody approved the days or nobody knows them (FR-HLT-18)', async () => {
    const { id } = await world.batch(owner, farmId);
    expect(await gave(id, treated({ productId: unapproved }))).toMatchObject({
      withdrawalDays: 5,
      withdrawalUntil: '2026-12-30',
      withdrawalVerified: false,
    });
    expect(await status(id)).toMatchObject({
      blocked: false,
      blockedUntil: null,
      needsVetConfirmation: true,
      unverifiedUntil: '2026-12-30',
      verified: false,
    });
    expect(await status(id, '?date=2026-12-31')).toMatchObject(FREE);
    expect(await gave(id, treated({ productName: 'হাতে লেখা ওষুধ' }))).toMatchObject({
      withdrawalDays: null,
      withdrawalUntil: null,
      withdrawalVerified: false,
    });
    expect(await status(id, '?date=2027-06-30')).toMatchObject({
      needsVetConfirmation: true,
      unverifiedUntil: null,
      products: [{ productName: 'হাতে লেখা ওষুধ' }],
    });
    expect(await blockedUntil(id)).toBeNull();
  });

  it('takes approved days before the label, and leaves out goods without a period', async () => {
    const { id } = await world.batch(owner, farmId);
    const use = { qty: '1', qtyUnit: 'PIECE', negativeStockOverride: { reason: 'বিল পরে' } };
    const from = async (item: Body) => gave(id, treated({ itemId: await newItem(item), ...use }));
    const days = (d: number, until: string, verified: boolean) => ({
      withdrawalDays: d,
      withdrawalUntil: until,
      withdrawalVerified: verified,
    });
    expect(await from({ productId: approved, withdrawalDays: 1 })).toMatchObject(days(7, '2027-01-01', true));
    expect(await from({ productId: unapproved, withdrawalDays: 9 })).toMatchObject(
      days(9, '2027-01-03', false),
    );
    expect(await from({ name: 'লেবেল', withdrawalDays: 4 })).toMatchObject(days(4, '2026-12-29', false));
    const mineral = await from({ name: 'মিনারেল', category: 'MINERAL' });
    expect(mineral).toMatchObject({ withdrawalDays: null, withdrawalVerified: null });
    const now = await status(id);
    expect(now).toMatchObject({ blockedUntil: '2027-01-01', unverifiedUntil: '2027-01-03' });
    expect(now['products']).toHaveLength(3);
  });

  it('forgets a cancelled record', async () => {
    const { id } = await world.batch(owner, farmId);
    const first = await gave(id, treated({ productId: approved }));
    const second = await gave(id, treated({ productId: approved, eventDate: '2026-12-27' }));
    expect(await blockedUntil(id)).toBe('2027-01-03');
    await cancel(second.id);
    expect(await status(id)).toMatchObject({
      blockedUntil: '2027-01-01',
      products: [{ healthEventId: first.id }],
    });
    expect(await blockedUntil(id)).toBe('2027-01-01');
    await cancel(first.id);
    expect(await status(id)).toMatchObject(FREE);
    expect(await blockedUntil(id)).toBeNull();
  });

  it('keeps what was known on the day of the record', async () => {
    const { id } = await world.batch(owner, farmId);
    const productId = await newProduct('Changing medicine', 7, true);
    const body = treated({ id: uuid7(), productId });
    const event = await gave(id, body);
    await world.admin.product.update({ where: { id: productId }, data: { withdrawalDays: 1 } });
    expect(await gave(id, body)).toEqual(event);
    expect(await status(id)).toMatchObject({ blockedUntil: '2027-01-01' });
  });

  it('refuses days sent by a phone, a wrong date, and those without access', async () => {
    const { id } = await world.batch(owner, farmId);
    const elsewhere = await world.batch(owner, otherFarmId);
    for (const own of [{ withdrawalDays: 0 }, { withdrawalUntil: TODAY }, { withdrawalVerified: true }]) {
      await give(id, treated({ productId: approved, ...own })).expect(400);
    }
    for (const date of ['2026-02-30', 'today', '']) await ask(id, `?date=${date}`).expect(400);
    await ask(uuid7()).expect(404);
    await ask(elsewhere.id, '', worker).expect(404);
    await ask(id, '', stranger, stranger.tenantId).expect(404);
    await ask(id, '', stranger).expect(403);
  });

  it('goes to the phones with the record and the figures', async () => {
    const { nextToken } = await world.pull(worker);
    const { id } = await world.batch(owner, farmId);
    const record = op(owner.tenantId, 'health_event', 'INSERT', uuid7(), {
      batchId: id,
      ...treated({ productId: approved }),
    });
    const withdrawal = { withdrawalDays: 7, withdrawalUntil: '2027-01-01', withdrawalVerified: true };
    expect(await world.one(worker, record)).toMatchObject({ status: 'APPLIED', serverRow: withdrawal });
    const { changes } = await world.pull(worker, nextToken);
    const rowOf = (entity: string, rowId: unknown) =>
      changes.find((c) => c.entity === entity && c.id === rowId)?.row;
    expect(rowOf('health_event', record['id'])).toMatchObject(withdrawal);
    expect(rowOf('batch_kpi', id)).toMatchObject({ withdrawalBlockedUntil: '2027-01-01' });
  });
});
