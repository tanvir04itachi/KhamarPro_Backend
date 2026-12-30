import { uuid7 } from '../../src/shared';
import { BROILER, type Body, FARM, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

/** A Newcastle vaccine in the seeded catalog. */
const VACCINE_PRODUCT = '0193d000-0007-7000-8000-000000000001';

/** B20 suppliers, items, purchases and stock (APIEndpoint §13, §16; FR-INV-01, -02, -04, -13; FR-BAT-01). */
describe('Inventory and purchases (B20) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let tenant: string;
  let sharedFarm: string;
  let otherFarm: string;
  let supplierId: string;

  const newFarm = async (): Promise<string> => (await world.create(owner, '/farms', FARM)).id;
  const newItem = async (body: Body = {}): Promise<string> =>
    (
      await world.create(owner, '/inventory/items', {
        name: 'গ্রোয়ার ফিড',
        category: 'FEED',
        unit: 'KG',
        packSizeKg: '25',
        ...body,
      })
    ).id;
  const bill = (farmId: string, itemId: string, over: Body = {}, line: Body = {}): Body => ({
    farmId,
    supplierId,
    purchaseDate: '2026-12-02',
    lines: [{ itemId, qty: '50', qtyUnit: 'BAG', unitPrice: '3000.00', cashUnitPrice: '2850.00', ...line }],
    transportCost: '500.00',
    paymentStatus: 'CREDIT',
    dueDate: '2026-12-30',
    ...over,
  });
  const send = (who: Phone, path: string, body: Body, tenantId = tenant) =>
    world.call(who, 'post', path, tenantId).send(body);
  const buy = (body: Body, who = owner) => send(who, '/inventory/purchases', body);
  const get = (who: Phone, path: string, status = 200) => world.call(who, 'get', path, tenant).expect(status);
  const read = async <T = Body>(who: Phone, path: string): Promise<T> =>
    (await get(who, path)).body.data as T;
  const stockOf = (farmId: string, who = owner) =>
    read<Body & { items: Body[]; feed: Body }>(who, `/inventory/stock?farmId=${farmId}`);

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    manager = await world.signUp();
    worker = await world.signUp();
    accountant = await world.signUp();
    stranger = await world.signUp();
    tenant = owner.tenantId;
    sharedFarm = await newFarm();
    otherFarm = await newFarm();
    await world.join(owner, manager, 'MANAGER', [sharedFarm]);
    await world.join(owner, worker, 'WORKER', [sharedFarm]);
    await world.join(owner, accountant, 'ACCOUNTANT', [sharedFarm]);
    supplierId = (await world.create(owner, '/suppliers', { type: 'FEED', name: 'করিম ফিড' })).id;
  }, 120_000);

  afterAll(() => world?.stop());

  it('turns a bill into lots, movements and stock with the landed cost (M-48)', async () => {
    const [farmId, itemId] = [await newFarm(), await newItem()];
    const line = { batchNo: 'F-2611', expiryDate: '2027-01-20' };
    const saved = (await buy(bill(farmId, itemId, {}, line)).expect(201)).body.data as Body;
    expect(saved).toMatchObject({
      farmId,
      supplierName: 'করিম ফিড',
      total: '150500.00',
      paid: '0.00',
      due: '150500.00',
      creditMarkup: '7500.00',
      creditMarkupPct: '5.26',
      version: 1,
      lines: [
        { itemId, qtyBase: '1250.000', unit: 'KG', lineTotal: '150000.00', landedUnitCost: '120.400000' },
      ],
    });
    expect(await read(owner, `/inventory/purchases/${saved['id'] as string}`)).toEqual(saved);

    expect(await stockOf(farmId)).toMatchObject({
      totalValue: '150500.00',
      items: [{ itemId, qtyOnHand: '1250.000', avgCost: '120.400000', nextExpiry: '2027-01-20' }],
      feed: { onHandKg: '1250.000', dailyUseKg: '0.000', daysRemaining: null, low: false },
    });
    const lots = await read<Body[]>(owner, `/inventory/items/${itemId}/lots?farmId=${farmId}`);
    expect(lots).toMatchObject([{ batchNo: 'F-2611', qtyRemaining: '1250.000', receivedOn: '2026-12-02' }]);
    const moves = await read<Body[]>(owner, `/inventory/movements?farmId=${farmId}`);
    expect(moves).toMatchObject([
      { type: 'PURCHASE', qty: '1250.000', value: '150500.00', refType: 'PURCHASE', refId: saved['id'] },
    ]);
    const soon = (days: number) =>
      read<Body[]>(owner, `/inventory/expiring?farmId=${farmId}&withinDays=${days}`);
    expect(await soon(23)).toMatchObject([{ itemId, daysLeft: 23 }]);
    expect(await soon(22)).toEqual([]);
  });

  it('is saved once, whatever is sent again', async () => {
    const [farmId, itemId] = [await newFarm(), await newItem()];
    const body = bill(farmId, itemId, { id: uuid7() });
    const twice = await Promise.all([buy(body), buy(body)]);
    expect(twice.map((r) => r.status)).toEqual([201, 201]);
    expect(twice[1].body.data).toEqual(twice[0].body.data);
    const other = await buy({ ...body, transportCost: '600' }).expect(409);
    expect(other.body.error.code).toBe('DUPLICATE_CLIENT_ID');
    expect((await stockOf(farmId)).items).toMatchObject([{ qtyOnHand: '1250.000' }]);
  });

  it('counts purchases made at the same time, with two lines of one item', async () => {
    const [farmId, a, b] = [await newFarm(), await newItem(), await newItem()];
    const lines = [a, b, a].map((itemId) => ({ itemId, qty: '10', qtyUnit: 'KG', unitPrice: '50' }));
    const over = { transportCost: '0', dueDate: null };
    const results = await Promise.all(
      [lines, [...lines].reverse(), lines, [...lines].reverse()].map((l) =>
        buy(bill(farmId, a, { ...over, lines: l })),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const { items, totalValue } = await stockOf(farmId);
    expect(new Map(items.map((i) => [i['itemId'], i['qtyOnHand']]))).toEqual(
      new Map([
        [a, '80.000'],
        [b, '40.000'],
      ]),
    );
    expect(totalValue).toBe('6000.00');
  });

  it('says how long the feed lasts (AC-10, TV-04)', async () => {
    const [farmId, itemId] = [await newFarm(), await newItem()];
    await buy(bill(farmId, itemId, {}, { qty: '280', qtyUnit: 'KG' })).expect(201);
    const { id } = await world.batch(owner, farmId);
    // The oldest day is outside the window of 3.
    const eaten = { '2026-12-24': '900', '2026-12-25': '90', '2026-12-26': '100', '2026-12-27': '110' };
    for (const [recordDate, qty] of Object.entries(eaten)) {
      await world.create(owner, `/batches/${id}/daily-records`, {
        recordDate,
        mortality: 0,
        ...(recordDate === '2026-12-24' ? { lateReason: 'x' } : {}),
        feed: [{ qty, qtyUnit: 'KG' }],
      });
    }
    expect((await stockOf(farmId)).feed).toEqual({
      onHandKg: '280.000',
      dailyUseKg: '100.000',
      daysRemaining: '2.8',
      low: true,
      lowBelowDays: '3',
    });
  });

  it('lists purchases and movements newest first in pages', async () => {
    const [farmId, itemId] = [await newFarm(), await newItem()];
    for (const purchaseDate of ['2026-12-05', '2026-12-07', '2026-12-06', '2026-12-07']) {
      await buy(bill(farmId, itemId, { purchaseDate })).expect(201);
    }
    for (const [list, day] of [
      ['purchases', 'purchaseDate'],
      ['movements', 'movedOn'],
    ] as const) {
      const path = `/inventory/${list}?farmId=${farmId}`;
      const first = (await get(owner, `${path}&limit=3`)).body as {
        data: Body[];
        meta: { nextCursor: string };
      };
      const next = encodeURIComponent(first.meta.nextCursor);
      const rest = await read<Body[]>(owner, `${path}&limit=3&cursor=${next}`);
      const rows = [...first.data, ...rest];
      expect(rows.map((r) => r[day])).toEqual(['2026-12-07', '2026-12-07', '2026-12-06', '2026-12-05']);
      expect(new Set(rows.map((r) => r['id'])).size).toBe(4);
      expect(await read<Body[]>(owner, `${path}&from=2026-12-06&to=2026-12-06`)).toHaveLength(1);
      await get(owner, `${path}&cursor=x`, 400);
    }
    expect(await read(owner, `/inventory/purchases?farmId=${farmId}&supplierId=${uuid7()}`)).toEqual([]);
  });

  it.each<[string, Body, Body, Body]>([
    ['a day to come', { purchaseDate: '2026-12-29' }, {}, { field: 'purchaseDate', issue: 'inFuture' }],
    ['an unknown supplier', { supplierId: uuid7() }, {}, { field: 'supplierId', issue: 'notFound' }],
    ['an unknown item', {}, { itemId: uuid7() }, { field: 'lines.0.itemId', issue: 'notFound' }],
    [
      'a unit that does not fit',
      {},
      { qtyUnit: 'VIAL' },
      { field: 'lines.0.qtyUnit', issue: 'unitDoesNotFit' },
    ],
    ['PAID without a method', { paymentStatus: 'PAID', dueDate: null }, {}, { field: 'paymentMethod' }],
    ['a dealer offset', { paymentMethod: 'DEALER_OFFSET' }, {}, { field: 'paymentMethod' }],
    ['no lines', { lines: [] }, {}, { field: 'lines' }],
    ['a float', { transportCost: 500 }, {}, { field: 'transportCost' }],
  ])('refuses %s and saves nothing', async (_, over, line, detail) => {
    const [farmId, itemId] = [await newFarm(), await newItem()];
    const res = await buy(bill(farmId, itemId, over, line)).expect(400);
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining(detail)]));
    expect((await stockOf(farmId)).items).toEqual([]);
  });

  it('shows money only to who may see finance, and stock only of own farms', async () => {
    const itemId = await newItem();
    const made = await buy(bill(sharedFarm, itemId), manager).expect(201);
    const id = made.body.data.id as string;
    expect(made.body.data).not.toHaveProperty('total');
    expect(made.body.data.lines[0]).not.toHaveProperty('unitPrice');
    expect(await read(accountant, `/inventory/purchases/${id}`)).toMatchObject({ total: '150500.00' });
    const seen = await stockOf(sharedFarm, worker);
    expect(seen).not.toHaveProperty('totalValue');
    expect(seen.items[0]).not.toHaveProperty('avgCost');
    expect(seen.items[0]).toHaveProperty('qtyOnHand');
    const lots = await read<Body[]>(worker, `/inventory/items/${itemId}/lots`);
    expect(lots[0]).not.toHaveProperty('unitCost');

    // Purchases are recorded by owners and managers (SRS §3.2).
    await buy(bill(sharedFarm, itemId), accountant).expect(403);
    await buy(bill(sharedFarm, itemId), worker).expect(403);
    await get(worker, '/inventory/purchases', 403);
    await send(accountant, '/inventory/items', { name: 'x', category: 'OTHER', unit: 'KG' }).expect(403);

    const hidden = await buy(bill(otherFarm, itemId)).expect(201);
    await buy(bill(otherFarm, itemId), manager).expect(404);
    await get(manager, `/inventory/stock?farmId=${otherFarm}`, 404);
    await get(manager, `/inventory/movements?farmId=${otherFarm}`, 404);
    await get(manager, `/inventory/purchases/${hidden.body.data.id as string}`, 404);
    for (const list of ['purchases', 'movements', 'expiring', `items/${itemId}/lots`]) {
      const rows = await read<Body[]>(manager, `/inventory/${list}`);
      expect(rows.filter((r) => r['farmId'] !== sharedFarm)).toEqual([]);
    }
    await world.call(stranger, 'get', `/inventory/purchases/${id}`, stranger.tenantId).expect(404);
    await world.call(stranger, 'get', `/inventory/stock?farmId=${sharedFarm}`, stranger.tenantId).expect(404);
    await send(stranger, '/inventory/purchases', bill(sharedFarm, itemId), stranger.tenantId).expect(404);
  });

  describe('items', () => {
    const patch = (id: string, body: Body) =>
      world.call(owner, 'patch', `/inventory/items/${id}`, tenant).send(body);

    it('are kept with their product and label (FR-INV-01)', async () => {
      const body = {
        id: uuid7(),
        name: 'রাণীক্ষেত টিকা',
        category: 'VACCINE',
        unit: 'DOSE',
        dosesPerVial: 1000,
        productId: VACCINE_PRODUCT,
      };
      const saved = await world.create(owner, '/inventory/items', body);
      expect(saved).toMatchObject({ ...body, packSizeKg: null, version: 1 });
      expect(await world.create(owner, '/inventory/items', body)).toEqual(saved);
      await send(owner, '/inventory/items', { ...body, name: 'x' }).expect(409);
      const found = await read<Body[]>(
        owner,
        `/inventory/items?category=VACCINE&q=${encodeURIComponent('রাণী')}`,
      );
      expect(found.map((i) => i['id'])).toEqual([body.id]);
      expect(await read(owner, '/inventory/items?q=%25')).toEqual([]);
    });

    it.each<[Body, Body]>([
      [
        { unit: 'L', packSizeKg: null },
        { field: 'unit', issue: 'feedInKg' },
      ],
      [
        { category: 'OTHER', unit: 'L' },
        { field: 'packSizeKg', issue: 'onlyForKg' },
      ],
      [{ dosesPerVial: 10 }, { field: 'dosesPerVial', issue: 'onlyForDose' }],
      [{ productId: uuid7() }, { field: 'productId', issue: 'notFound' }],
      [{ productId: VACCINE_PRODUCT }, { field: 'productId', issue: 'otherCategory' }],
      [{ name: ' ' }, { field: 'name' }],
    ])('refuse %j', async (over, detail) => {
      const body = { name: 'x', category: 'FEED', unit: 'KG', packSizeKg: '25', ...over };
      const res = await send(owner, '/inventory/items', body).expect(400);
      expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining(detail)]));
    });

    it('change with a version, but not the unit once something was bought', async () => {
      const id = await newItem({ category: 'OTHER', packSizeKg: null });
      expect((await patch(id, { version: 1, unit: 'PIECE' }).expect(200)).body.data.version).toBe(2);
      await patch(id, { version: 1, name: 'x' }).expect(409);
      await patch(id, { name: 'x' }).expect(400);
      await patch(uuid7(), { version: 1, name: 'x' }).expect(404);
      await buy(bill(await newFarm(), id, {}, { qtyUnit: 'PIECE' })).expect(201);
      const res = await patch(id, { version: 2, unit: 'L' }).expect(400);
      expect(res.body.error.details).toMatchObject([{ field: 'unit', issue: 'hasStock' }]);
      await patch(id, { version: 2, name: 'নতুন' }).expect(200);
    });
  });

  describe('suppliers', () => {
    it('are added and edited by owner, manager and accountant', async () => {
      const id = (await world.create(owner, '/suppliers', { type: 'CHICK', name: 'হ্যাচারি' })).id;
      const edit = (who: Phone, body: Body) =>
        world.call(who, 'patch', `/suppliers/${id}`, tenant).send(body);
      const res = await edit(accountant, { version: 1, mobile: '+8801711000000' }).expect(200);
      expect(res.body.data).toMatchObject({ mobile: '+8801711000000', version: 2, openingBalance: '0.00' });
      await edit(manager, { version: 1, name: 'x' }).expect(409);
      await edit(worker, { version: 2, name: 'x' }).expect(403);
      await get(worker, '/suppliers', 403);
      expect(await read(manager, `/suppliers/${id}`)).not.toHaveProperty('openingBalance');
      const chicks = await read<Body[]>(owner, '/suppliers?type=CHICK');
      expect(chicks.map((s) => s['id'])).toEqual([id]);
      await world.call(stranger, 'get', `/suppliers/${id}`, stranger.tenantId).expect(404);
    });

    it('can be named on a batch (FR-BAT-01)', async () => {
      const farmId = await newFarm();
      const { id } = await world.batch(owner, farmId, { sourceSupplierId: supplierId });
      const batch = await read(owner, `/batches/${id}`);
      expect(batch).toMatchObject({ sourceSupplierId: supplierId });
      const patch = (sourceSupplierId: string | null, version: unknown) =>
        world.call(owner, 'patch', `/batches/${id}`, tenant).send({ sourceSupplierId, version });
      const res = await patch(uuid7(), batch['version']).expect(400);
      expect(res.body.error.details).toMatchObject([{ field: 'sourceSupplierId', issue: 'notFound' }]);
      const cleared = await patch(null, batch['version']).expect(200);
      expect(cleared.body.data.sourceSupplierId).toBeNull();
    });
  });

  describe('offline', () => {
    const insert = (entity: string, payload: Body, id = uuid7()) => op(tenant, entity, 'INSERT', id, payload);

    it('takes supplier, item and purchase from one phone and brings the stock to the others', async () => {
      const { nextToken } = await world.pull(worker);
      const supplier = insert('supplier', { type: 'FEED', name: 'নতুন ডিলার' });
      const item = insert('inventory_item', {
        name: 'স্টার্টার',
        category: 'FEED',
        unit: 'KG',
        packSizeKg: '50',
      });
      const [s, i] = [supplier['id'] as string, item['id'] as string];
      const purchase = insert('purchase', bill(sharedFarm, i, { supplierId: s }));
      expect((await world.push(manager, [supplier, item, purchase])).map((r) => r.status)).toEqual([
        'APPLIED',
        'APPLIED',
        'APPLIED',
      ]);
      expect((await world.one(manager, purchase)).status).toBe('DUPLICATE');
      const again = await world.one(manager, { ...purchase, opId: uuid7() });
      expect(again).toMatchObject({ status: 'DUPLICATE', serverVersion: 1 });

      const { changes } = await world.pull(worker, nextToken);
      const down = (entity: string) => changes.filter((c) => c.entity === entity);
      expect(down('stock_balance')).toMatchObject([
        { id: `${i}:${sharedFarm}`, row: { itemId: i, farmId: sharedFarm, qtyOnHand: '2500.000' } },
      ]);
      expect(down('stock_balance')[0]?.row).not.toHaveProperty('value');
      expect(down('stock_lot')).toMatchObject([{ row: { itemId: i, qtyRemaining: '2500.000' } }]);
      expect(down('stock_lot')[0]?.row).not.toHaveProperty('unitCost');
      expect(down('stock_movement')).toMatchObject([{ row: { refId: purchase['id'] } }]);
      expect(down('inventory_item')).toMatchObject([{ id: i }]);
      expect([...down('purchase'), ...down('supplier')]).toEqual([]);
      const own = (await world.pull(accountant)).changes.find((c) => c.id === purchase['id']);
      expect(own).toMatchObject({ entity: 'purchase', row: { total: '150500.00' } });
    });

    it('waits for what a purchase names, and follows the rules of REST', async () => {
      const itemId = await newItem();
      const push = (who: Phone, body: Body) => world.one(who, insert('purchase', body));
      for (const body of [
        bill(sharedFarm, uuid7()),
        bill(sharedFarm, itemId, { supplierId: uuid7() }),
        bill(uuid7(), itemId),
      ]) {
        expect(await push(owner, body)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      }
      expect(await push(manager, bill(otherFarm, itemId))).toMatchObject({
        error: { code: 'FORBIDDEN_FARM' },
      });
      expect(await push(accountant, bill(sharedFarm, itemId))).toMatchObject({
        error: { code: 'FORBIDDEN_ROLE' },
      });
      expect(await push(owner, bill(sharedFarm, itemId, { purchaseDate: '2026-12-29' }))).toMatchObject({
        error: { code: 'VALIDATION_FAILED' },
      });
      const batch = insert('batch', {
        farmId: sharedFarm,
        unitId: (await world.batch(owner, sharedFarm)).unitId,
        speciesId: BROILER,
        startDate: TODAY,
        initialQty: 10,
        unitCost: '1',
        sourceSupplierId: uuid7(),
      });
      expect(await world.one(owner, batch)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
    });

    it('merges edits of an item field by field', async () => {
      const id = await newItem({ category: 'OTHER' });
      const edit = (who: Phone, payload: Body) =>
        world.one(who, {
          ...op(tenant, 'inventory_item', 'UPDATE', id, payload),
          baseVersion: 1,
          changedFields: Object.keys(payload),
        });
      expect(await edit(owner, { name: 'নাম ২' })).toMatchObject({ status: 'APPLIED' });
      expect(await edit(manager, { shelfLifeDays: 90 })).toMatchObject({ status: 'MERGED' });
      const { version, ...item } = (
        await read<Body[]>(owner, '/inventory/items?category=OTHER&limit=100')
      ).find((i) => i['id'] === id) as Body;
      expect(version).toBe(3);
      expect(item).toMatchObject({ name: 'নাম ২', shelfLifeDays: 90 });
    });
  });
});
