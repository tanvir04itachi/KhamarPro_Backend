import { uuid7 } from '../../src/shared';
import { type Body, FARM, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

/** B21 feed out of stock, costing and adjustments (APIEndpoint §9, §13; FR-INV-03, -04, -06, -08; BR-03). */
describe('Consumption, costing and adjustments (B21) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let accountant: Phone;
  let stranger: Phone;
  /** Same people, but costed by lot. */
  let fifoOwner: Phone;
  let sharedFarm: string;
  const suppliers = new Map<Phone, string>();

  type Saved = Body & { id: string; version: number };
  const newFarm = async (who = owner): Promise<string> => (await world.create(who, '/farms', FARM)).id;
  const newItem = async (body: Body = {}, who = owner): Promise<string> => {
    const item = { name: 'গ্রোয়ার ফিড', category: 'FEED', unit: 'KG', packSizeKg: '25', ...body };
    return (await world.create(who, '/inventory/items', item)).id;
  };
  const send = (who: Phone, path: string, body: Body, tenantId = owner.tenantId) =>
    world.call(who, 'post', path, tenantId).send(body);
  const read = async <T = Body>(path: string, who = owner, tenantId = who.tenantId): Promise<T> =>
    (await world.call(who, 'get', path, tenantId).expect(200)).body.data as T;
  /** `kg` of an item at a price per kg. */
  const buy = (farmId: string, itemId: string, kg: string, unitPrice: string, over: Body = {}, who = owner) =>
    world.create(who, '/inventory/purchases', {
      farmId,
      supplierId: suppliers.get(who),
      purchaseDate: '2026-12-11',
      lines: [{ itemId, qty: kg, qtyUnit: 'KG', unitPrice }],
      paymentStatus: 'PAID',
      paymentMethod: 'CASH',
      ...over,
    });
  const eat = (batchId: string, itemId: string, kg: string, over: Body = {}): Body => ({
    batchId,
    body: { recordDate: TODAY, mortality: 0, feed: [{ itemId, qty: kg, qtyUnit: 'KG' }], ...over },
  });
  const record = (who: Phone, { batchId, body }: Body, tenantId = owner.tenantId) =>
    send(who, `/batches/${batchId as string}/daily-records`, body as Body, tenantId);
  const recorded = async (entry: Body, who = owner): Promise<Saved> =>
    (await record(who, entry, who.tenantId).expect(201)).body.data as Saved;
  const edit = (entry: Saved, body: Body, who = owner) =>
    world
      .call(who, 'patch', `/daily-records/${entry.id}`, owner.tenantId)
      .send({ version: entry.version, ...body });
  const itemOf = async (farmId: string, itemId: string, who = owner): Promise<Body | undefined> =>
    (await read<{ items: Body[] }>(`/inventory/stock?farmId=${farmId}`, who)).items.find(
      (i) => i['itemId'] === itemId,
    );
  const financeOf = async (batchId: string, who = owner): Promise<Body> =>
    (await read<{ finance: Body }>(`/batches/${batchId}/kpis`, who)).finance;
  const OVERRIDE = { negativeStockOverride: { reason: 'বিল পরে লেখা হবে' } };

  /** The stored figures must be what the movements and lots add up to (INV-04). */
  async function assertBooksBalance(farmId: string): Promise<void> {
    const where = { farmId };
    const [balances, moves, lots] = [
      await world.admin.stockBalance.findMany({ where }),
      await world.admin.stockMovement.groupBy({ by: ['itemId'], where, _sum: { qty: true, value: true } }),
      await world.admin.stockMovement.groupBy({ by: ['lotId'], where, _sum: { qty: true } }),
    ];
    for (const b of balances) {
      const sums = moves.find((m) => m.itemId === b.itemId)?._sum;
      expect([b.qtyOnHand.toFixed(3), b.value.toFixed(2)]).toEqual([
        sums?.qty?.toFixed(3) ?? '0.000',
        sums?.value?.toFixed(2) ?? '0.00',
      ]);
    }
    for (const lot of await world.admin.stockLot.findMany({ where })) {
      const sum = lots.find((l) => l.lotId === lot.id)?._sum.qty;
      expect(lot.qtyRemaining.toFixed(3)).toBe(sum?.toFixed(3));
    }
    for (const { id } of await world.admin.batch.findMany({ where })) {
      const stored = await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } });
      expect(stored.costToDate.toFixed(2)).toBe((await financeOf(id))['costToDate']);
    }
  }

  /** A farm with a batch and 100 kg at 50 plus 200 kg at 56: 54 a kg on average. */
  async function stocked(who = owner) {
    const [farmId, itemId] = [await newFarm(who), await newItem({}, who)];
    await buy(farmId, itemId, '100', '50', {}, who);
    await buy(farmId, itemId, '200', '56', { purchaseDate: '2026-12-12' }, who);
    return { farmId, itemId, batchId: (await world.batch(who, farmId)).id };
  }

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager, worker] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [accountant, stranger, fifoOwner] = [await world.signUp(), await world.signUp(), await world.signUp()];
    for (const who of [owner, fifoOwner]) {
      suppliers.set(who, (await world.create(who, '/suppliers', { type: 'FEED', name: 'করিম ফিড' })).id);
    }
    sharedFarm = await newFarm();
    await world.join(owner, manager, 'MANAGER', [sharedFarm]);
    await world.join(owner, worker, 'WORKER', [sharedFarm]);
    await world.join(owner, accountant, 'ACCOUNTANT', [sharedFarm]);
    await world.admin.tenant.update({
      where: { id: fifoOwner.tenantId },
      data: { settings: { costingMethod: 'FIFO' } },
    });
  }, 120_000);

  afterAll(() => world?.stop());

  describe('a daily entry takes its feed out of the stock (FR-INV-03, FR-INV-08)', () => {
    it('at the average cost, oldest lot first', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const saved = await recorded(
        eat(batchId, itemId, '0', { feed: [{ itemId, qty: '6', qtyUnit: 'BAG' }] }),
      );
      expect(saved).toMatchObject({
        feed: [{ itemId, feedName: 'গ্রোয়ার ফিড', kgPerUnit: '25.000', kg: '150.000' }],
        negativeStock: false,
        negativeStockReason: null,
      });
      expect(await itemOf(farmId, itemId)).toMatchObject({
        qtyOnHand: '150.000',
        avgCost: '54.000000',
        value: '8100.00',
      });
      expect(await read(`/inventory/items/${itemId}/lots?farmId=${farmId}`)).toMatchObject([
        { qtyRemaining: '150.000', unitCost: '56.000000' },
      ]);
      const moves = await read<Body[]>(`/inventory/movements?farmId=${farmId}&from=${TODAY}`);
      expect(moves).toHaveLength(2);
      for (const m of moves) {
        expect(m).toMatchObject({ type: 'CONSUME', refType: 'DAILY_RECORD', refId: saved.id, batchId });
        expect(m).toMatchObject({ createdBy: owner.userId, movedOn: TODAY });
      }
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '8100.00', costToDate: '48100.00' });
      const listed = await read<Body>(`/batches/${batchId}`);
      expect(listed).toMatchObject({ placementCost: '40000.00' });
      await assertBooksBalance(farmId);
    });

    it('at the cost of each lot when the farm works with FIFO', async () => {
      const { farmId, itemId, batchId } = await stocked(fifoOwner);
      await recorded(eat(batchId, itemId, '150'), fifoOwner);
      expect(await financeOf(batchId, fifoOwner)).toMatchObject({ feedCost: '7800.00' });
      expect(await itemOf(farmId, itemId, fifoOwner)).toMatchObject({
        qtyOnHand: '150.000',
        avgCost: '56.000000',
        value: '8400.00',
      });
    });

    it('moves only the difference when it is corrected, also to another feed', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const other = await newItem({ name: 'স্টার্টার' });
      await buy(farmId, other, '50', '70');
      let entry = await recorded(eat(batchId, itemId, '150'));
      const now = async () => [
        (await itemOf(farmId, itemId))?.['qtyOnHand'],
        (await itemOf(farmId, other))?.['qtyOnHand'],
        (await financeOf(batchId))['feedCost'],
      ];
      const change = async (feed: Body[]) => {
        entry = (await edit(entry, { feed }).expect(200)).body.data as Saved;
        await assertBooksBalance(farmId);
      };
      await change([{ itemId, qty: '160', qtyUnit: 'KG' }]);
      expect(await now()).toEqual(['140.000', '50.000', '8640.00']);
      await change([{ itemId, qty: '90', qtyUnit: 'KG' }]);
      expect(await now()).toEqual(['210.000', '50.000', '4860.00']);
      await change([{ itemId: other, qty: '10', qtyUnit: 'KG' }]);
      expect(await now()).toEqual(['300.000', '40.000', '700.00']);
      // Something else in the entry does not touch the stock.
      const before = (await read<Body[]>(`/inventory/movements?farmId=${farmId}&limit=100`)).length;
      entry = (await edit(entry, { mortality: 1 }).expect(200)).body.data as Saved;
      expect((await read<Body[]>(`/inventory/movements?farmId=${farmId}&limit=100`)).length).toBe(before);
      await change([]);
      expect(await now()).toEqual(['300.000', '50.000', '0.00']);
    });

    it('once, whatever is sent again, also after the item was renamed', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const entry = eat(batchId, itemId, '0', {
        id: uuid7(),
        feed: [{ itemId, qty: '1', qtyUnit: 'BAG' }],
      });
      const sent = await Promise.all([record(owner, entry), record(owner, entry)]);
      expect(sent.map((r) => r.status)).toEqual([201, 201]);
      await world
        .call(owner, 'patch', `/inventory/items/${itemId}`, owner.tenantId)
        .send({ version: 1, name: 'নতুন নাম', packSizeKg: '50' })
        .expect(200);
      expect(await recorded(entry)).toMatchObject({ feed: [{ feedName: 'গ্রোয়ার ফিড', kg: '25.000' }] });
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '275.000' });
    });

    it('refuses what is no feed, and leaves feed without an item out of the stock', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const vaccine = await newItem({ category: 'OTHER', packSizeKg: null });
      const res = await record(owner, eat(batchId, vaccine, '1')).expect(400);
      expect(res.body.error.details).toEqual([{ field: 'feed.0.itemId', issue: 'noFeed' }]);
      await recorded(eat(batchId, itemId, '0', { feed: [{ qty: '10', qtyUnit: 'KG' }] }));
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '300.000' });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '0.00' });
    });

    it('a bill that settles feed of a batch does not deadlock with an entry of that batch', async () => {
      const farmId = await newFarm();
      const { id: batchId } = await world.batch(owner, farmId);
      const [late, other] = [await newItem(), await newItem()];
      await recorded(eat(batchId, late, '10', { ...OVERRIDE, recordDate: '2026-12-27' }));
      await buy(farmId, other, '100', '50');
      const waiting = async (count: number): Promise<void> => {
        for (let i = 0; i < 200; i += 1) {
          const [row] = await world.admin.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          if (row?.n === count) return;
          await new Promise((r) => setTimeout(r, 25));
        }
        throw new Error('not waiting');
      };
      // Both wait for the figures of the batch, the bill first.
      const sent = await world.admin.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM batch_kpi WHERE batch_id = ${batchId}::uuid FOR UPDATE`;
          const bill = buy(farmId, late, '100', '60');
          bill.catch(() => undefined);
          await waiting(1);
          const entry = recorded(eat(batchId, other, '20'));
          entry.catch(() => undefined);
          await waiting(2);
          return [bill, entry];
        },
        { timeout: 20_000 },
      );
      await Promise.all(sent);
      await assertBooksBalance(farmId);
    });

    it('counts everything when purchases, entries and corrections come at the same time', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const batches = [batchId, (await world.batch(owner, farmId)).id, (await world.batch(owner, farmId)).id];
      const first = await recorded(eat(batchId, itemId, '40'));
      const results = await Promise.all([
        ...batches.flatMap((b) => [
          record(owner, eat(b, itemId, '100', OVERRIDE)),
          record(owner, eat(b, itemId, '50', OVERRIDE)),
        ]),
        edit(first, { feed: [{ itemId, qty: '20', qtyUnit: 'KG' }] }),
        ...[1, 2, 3].map(() =>
          send(owner, '/inventory/purchases', {
            farmId,
            supplierId: suppliers.get(owner),
            purchaseDate: '2026-12-13',
            lines: [{ itemId, qty: '60', qtyUnit: 'KG', unitPrice: '60' }],
            paymentStatus: 'PAID',
            paymentMethod: 'CASH',
          }),
        ),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, ...Array<number>(9).fill(201)]);
      // 300 + 180 bought, 450 + 20 eaten.
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '10.000' });
      await assertBooksBalance(farmId);
    }, 60_000);
  });

  describe('more than there is (BR-03)', () => {
    it('is refused, unless somebody says why', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const res = await record(owner, eat(batchId, itemId, '310')).expect(422);
      expect(res.body.error).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: [{ field: 'feed', issue: 'notEnough', itemId, available: '300.000', missing: '10.000' }],
      });
      expect(await read(`/batches/${batchId}/daily-records`)).toEqual([]);

      const sent = await record(owner, eat(batchId, itemId, '310', OVERRIDE)).expect(201);
      expect(sent.body.data).toMatchObject({
        negativeStock: true,
        negativeStockReason: OVERRIDE.negativeStockOverride.reason,
      });
      expect(sent.body.warnings).toMatchObject([{ code: 'NEGATIVE_STOCK_OVERRIDE' }]);
      expect(await itemOf(farmId, itemId)).toMatchObject({
        qtyOnHand: '-10.000',
        daysRemaining: '0.0',
        low: true,
      });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '16740.00' });

      // The bill arrives: what was eaten before it gets its real cost.
      await buy(farmId, itemId, '100', '60');
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '90.000', value: '5400.00' });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '16800.00' });
      expect(await read(`/daily-records/${sent.body.data.id as string}`)).toMatchObject({
        negativeStockReason: OVERRIDE.negativeStockOverride.reason,
      });
      await assertBooksBalance(farmId);
    });

    it('works for a feed that was never bought, and for a correction', async () => {
      const [farmId, itemId] = [await newFarm(), await newItem()];
      const { id: batchId } = await world.batch(owner, farmId);
      const entry = await recorded(eat(batchId, itemId, '20', OVERRIDE));
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '0.00' });
      const feed = [{ itemId, qty: '30', qtyUnit: 'KG' }];
      await edit(entry, { feed }).expect(422);
      await edit(entry, { feed, ...OVERRIDE }).expect(200);
      await buy(farmId, itemId, '30', '50');
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '0.000', value: '0.00' });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '1500.00' });
      await assertBooksBalance(farmId);
    });
  });

  it('a late entry takes its feed when it is approved (BR-05)', async () => {
    const itemId = await newItem();
    await buy(sharedFarm, itemId, '100', '50');
    const { id: batchId } = await world.batch(owner, sharedFarm);
    const late = (kg: string, over: Body = {}) =>
      eat(batchId, itemId, kg, { recordDate: '2026-12-20', lateReason: 'ছুটি', ...over });
    const [ok, no, tooMuch] = [late('40'), late('30'), late('70')];
    for (const entry of [ok, no, tooMuch]) await record(worker, entry).expect(201);
    expect(await itemOf(sharedFarm, itemId)).toMatchObject({ qtyOnHand: '100.000' });

    const queue = (
      await read<(Body & { id: string; entry: { feed: Body[] } })[]>('/approvals/late-entries?limit=100')
    ).filter((a) => a.entry.feed[0]?.['itemId'] === itemId);
    const decide = (kg: string, what: string, body: Body = {}) => {
      const id = queue.find((a) => a.entry.feed[0]?.['kg'] === `${kg}.000`)?.id ?? '';
      return send(manager, `/approvals/late-entries/${id}/${what}`, body);
    };
    await decide('40', 'approve').expect(200);
    await decide('40', 'approve').expect(200);
    await decide('30', 'reject', { note: 'ভুল' }).expect(200);
    expect(await itemOf(sharedFarm, itemId)).toMatchObject({ qtyOnHand: '60.000' });
    expect((await decide('70', 'approve').expect(422)).body.error.code).toBe('INSUFFICIENT_STOCK');
    await decide('70', 'approve', OVERRIDE).expect(200);
    expect(await itemOf(sharedFarm, itemId)).toMatchObject({ qtyOnHand: '-10.000' });
    expect(await financeOf(batchId)).toMatchObject({ feedCost: '5500.00' });
    await assertBooksBalance(sharedFarm);
  });

  it('says per feed how long it lasts (AC-10, TV-04)', async () => {
    const [farmId, a, b, unused] = [
      await newFarm(),
      await newItem(),
      await newItem({ name: 'খ' }),
      await newItem({ name: 'গ' }),
    ];
    for (const itemId of [a, b, unused]) await buy(farmId, itemId, '1000', '50');
    const { id: batchId } = await world.batch(owner, farmId);
    // The oldest day is outside the window of 3; the second feed is given on one of the three days.
    for (const [recordDate, qty] of Object.entries({
      '2026-12-25': '420',
      '2026-12-26': '90',
      '2026-12-27': '100',
      '2026-12-28': '110',
    })) {
      const feed = [{ itemId: a, qty, qtyUnit: 'KG' }];
      if (recordDate === '2026-12-27') feed.push({ itemId: b, qty: '30', qtyUnit: 'KG' });
      await recorded(eat(batchId, a, '0', { recordDate, feed }));
    }
    expect(await itemOf(farmId, a)).toMatchObject({ qtyOnHand: '280.000', daysRemaining: '2.8', low: true });
    expect(await itemOf(farmId, b)).toMatchObject({
      qtyOnHand: '970.000',
      daysRemaining: '97.0',
      low: false,
    });
    expect(await itemOf(farmId, unused)).toMatchObject({ daysRemaining: null, low: false });
    // 2250 kg in store, 110 kg a day.
    expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({ feedDaysRemaining: '20.5' });
  });

  describe('adjustments (FR-INV-06; M-49, W-27)', () => {
    const adjust = (who: Phone, body: Body, tenantId = owner.tenantId) =>
      send(who, '/inventory/adjustments', { reason: 'SPOILAGE', note: 'বৃষ্টিতে নষ্ট', ...body }, tenantId);

    it('of an owner count at once and are not charged to a batch', async () => {
      const { farmId, itemId, batchId } = await stocked();
      const body = { id: uuid7(), farmId, itemId, qty: '-25' };
      const saved = (await adjust(owner, body).expect(201)).body.data as Body;
      expect(saved).toMatchObject({
        status: 'APPROVED',
        qty: '-25.000',
        decidedBy: owner.userId,
        unit: 'KG',
      });
      expect((await adjust(owner, body).expect(201)).body.data).toEqual(saved);
      await adjust(owner, { ...body, qty: '-26' }).expect(409);
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '275.000', value: '14850.00' });
      const [move] = await read<Body[]>(`/inventory/movements?farmId=${farmId}`);
      expect(move).toMatchObject({
        type: 'ADJUST',
        refType: 'ADJUSTMENT',
        refId: saved['id'],
        batchId: null,
      });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '0.00' });

      // A count that found more becomes stock at the average cost, and covers what was used without stock.
      await recorded(eat(batchId, itemId, '280', OVERRIDE));
      await adjust(owner, { farmId, itemId, qty: '15', reason: 'COUNT' }).expect(201);
      expect(await itemOf(farmId, itemId)).toMatchObject({ qtyOnHand: '10.000', avgCost: '54.000000' });
      await assertBooksBalance(farmId);
    });

    it('of a manager wait for the owner', async () => {
      const itemId = await newItem();
      await buy(sharedFarm, itemId, '100', '50');
      const ask = async (qty: string) =>
        (await adjust(manager, { farmId: sharedFarm, itemId, qty }).expect(201)).body.data as Saved;
      const [ok, no, much] = [await ask('-10'), await ask('-20'), await ask('-95')];
      expect(ok).toMatchObject({ status: 'PENDING', decidedBy: null });
      expect(await itemOf(sharedFarm, itemId)).toMatchObject({ qtyOnHand: '100.000' });
      const waiting = await read<Body[]>(`/inventory/adjustments?farmId=${sharedFarm}&status=PENDING`);
      expect(waiting.map((a) => a['id']).sort()).toEqual([ok.id, no.id, much.id].sort());

      const decide = (id: string, what: string, body: Body = {}, who = owner) =>
        send(who, `/inventory/adjustments/${id}/${what}`, body);
      await decide(ok.id, 'approve', {}, manager).expect(403);
      const both = await Promise.all([decide(ok.id, 'approve'), decide(ok.id, 'approve')]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      await decide(no.id, 'reject').expect(400);
      expect((await decide(no.id, 'reject', { note: 'গুনে দেখুন' }).expect(200)).body.data).toMatchObject({
        status: 'REJECTED',
        decisionNote: 'গুনে দেখুন',
        version: 2,
      });
      const late = await decide(no.id, 'approve').expect(400);
      expect(late.body.error.details).toMatchObject([{ issue: 'alreadyDecided', status: 'REJECTED' }]);
      expect(await itemOf(sharedFarm, itemId)).toMatchObject({ qtyOnHand: '90.000' });
      // Nothing to override here: more than there is cannot spoil. The request stays open.
      expect((await decide(much.id, 'approve').expect(422)).body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(await read(`/inventory/adjustments?farmId=${sharedFarm}&status=PENDING`)).toHaveLength(1);
      await decide(uuid7(), 'approve').expect(404);
      await assertBooksBalance(sharedFarm);
    });

    it('are refused when they make no sense or are not allowed', async () => {
      const { farmId, itemId } = await stocked();
      const issue = async (body: Body) =>
        (await adjust(owner, { farmId, itemId, qty: '-1', ...body }).expect(400)).body.error
          .details as Body[];
      expect(await issue({ qty: '5' })).toMatchObject([{ field: 'qty', issue: 'mustBeNegative' }]);
      expect(await issue({ qty: '0', reason: 'COUNT' })).toMatchObject([{ field: 'qty', issue: 'zero' }]);
      expect(await issue({ itemId: uuid7() })).toMatchObject([{ field: 'itemId', issue: 'notFound' }]);
      expect(await issue({ note: ' ' })).toMatchObject([{ field: 'note' }]);
      expect(await issue({ reason: 'FIRE' })).toMatchObject([{ field: 'reason' }]);
      await adjust(owner, { farmId, itemId, qty: '-301' }).expect(422);
      expect(await read(`/inventory/adjustments?farmId=${farmId}`)).toEqual([]);
      await adjust(manager, { farmId, itemId, qty: '-1' }).expect(404);
      for (const who of [worker, accountant]) {
        await adjust(who, { farmId: sharedFarm, itemId, qty: '-1' }).expect(403);
      }
      await adjust(stranger, { farmId, itemId, qty: '-1' }, stranger.tenantId).expect(404);
      const seen = await read<Body[]>('/inventory/adjustments?limit=100', manager, owner.tenantId);
      expect(seen.filter((a) => a['farmId'] !== sharedFarm)).toEqual([]);
    });
  });

  describe('offline', () => {
    const insert = (entity: string, payload: Body, over: Body = {}) =>
      op(owner.tenantId, entity, 'INSERT', uuid7(), payload, over);

    it('takes item, entry and adjustment of one phone and brings the stock to the others', async () => {
      const { id: batchId } = await world.batch(owner, sharedFarm);
      const { nextToken } = await world.pull(accountant);
      const item = insert('inventory_item', {
        name: 'লেয়ার',
        category: 'FEED',
        unit: 'KG',
        packSizeKg: '50',
      });
      const itemId = item['id'] as string;
      const entry = (over: Body = {}) =>
        insert('daily_record', { ...(eat('', itemId, '20').body as Body), batchId, ...over });
      const lost = insert('stock_adjustment', {
        farmId: sharedFarm,
        itemId,
        qty: '-5',
        reason: 'THEFT',
        note: 'চুরি',
      });
      const early = entry();
      expect(await world.one(manager, early)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      expect(await world.one(manager, lost)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      expect(await world.one(manager, item)).toMatchObject({ status: 'APPLIED' });
      expect(await world.one(manager, entry())).toMatchObject({ error: { code: 'INSUFFICIENT_STOCK' } });
      const short = await world.one(manager, entry(OVERRIDE));
      expect(short).toMatchObject({
        status: 'APPLIED',
        warnings: [{ code: 'NEGATIVE_STOCK_OVERRIDE' }],
      });
      expect(await world.one(manager, { ...lost, opId: uuid7() })).toMatchObject({ status: 'APPLIED' });
      expect(await world.one(worker, insert('stock_adjustment', lost['payload'] as Body))).toMatchObject({
        error: { code: 'FORBIDDEN_ROLE' },
      });

      const { changes } = await world.pull(accountant, nextToken);
      expect(changes.find((c) => c.entity === 'stock_adjustment')).toMatchObject({
        id: lost['id'],
        row: { status: 'PENDING', qty: '-5.000' },
      });
      expect(changes.find((c) => c.entity === 'stock_balance')).toMatchObject({
        row: { itemId, qtyOnHand: '-20.000' },
      });
      expect(changes.find((c) => c.entity === 'stock_movement')).toMatchObject({
        row: { type: 'CONSUME', batchId, lotId: null },
      });
    });
  });
});
