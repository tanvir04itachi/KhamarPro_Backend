import { uuid7 } from '../../src/shared';
import { expectBooksBalance } from '../helpers/books';
import { type Body, FARM, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/**
 * B29 what is owed to suppliers, and a purchase that was wrong (APIEndpoint §13, §15, §16; FR-FIN-04, -08;
 * owner's decision of 30 Dec 2026; M-88, W-44).
 */
describe('Suppliers and cancelled purchases (B29) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let accountant: Phone;
  let worker: Phone;
  let stranger: Phone;
  /** Same person, but costed by lot. */
  let fifoOwner: Phone;
  let farmId: string;
  let otherFarmId: string;
  let itemId: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch', path: string) =>
    world.call(who, method, path, [stranger, fifoOwner].includes(who) ? who.tenantId : owner.tenantId);
  const read = async <T = Body>(path: string, who = owner): Promise<T> =>
    (await as(who, 'get', path).expect(200)).body.data as T;
  const newSupplier = async (body: Body = {}, who = owner): Promise<string> =>
    (await world.create(who, '/suppliers', { type: 'FEED', name: 'করিম ফিড', ...body })).id;
  const newItem = async (who = owner): Promise<string> =>
    (
      await world.create(who, '/inventory/items', {
        name: 'গ্রোয়ার',
        category: 'FEED',
        unit: 'KG',
        packSizeKg: '25',
      })
    ).id;
  const buy = (supplierId: string, kg: string, unitPrice: string, over: Body = {}, who = owner) =>
    as(who, 'post', '/inventory/purchases').send({
      farmId,
      supplierId,
      purchaseDate: '2026-12-11',
      lines: [{ itemId, qty: kg, qtyUnit: 'KG', unitPrice }],
      paymentStatus: 'CREDIT',
      ...over,
    });
  const bought = async (...args: Parameters<typeof buy>): Promise<Saved> =>
    (await buy(...args).expect(201)).body.data as Saved;
  const purchase = (id: string, who = owner): Promise<Body> => read(`/inventory/purchases/${id}`, who);
  const CASH = { paymentStatus: 'PAID', paymentMethod: 'CASH' };
  const pay = (partyId: string, amount: string, over: Body = {}, who = owner) =>
    as(who, 'post', '/payments').send({
      farmId,
      partyType: 'SUPPLIER',
      partyId,
      direction: 'OUT',
      amount,
      method: 'BKASH',
      paidOn: TODAY,
      ...over,
    });
  const paid = async (...args: Parameters<typeof pay>): Promise<Saved> =>
    (await pay(...args).expect(201)).body.data as Saved;
  const cancelBill = (id: string, who = owner) =>
    as(who, 'post', `/inventory/purchases/${id}/cancel`).send({ reason: 'দাম ভুল' });
  const ledger = (supplierId: string, query = '', who = owner): Promise<Body & { lines: Body[] }> =>
    read(`/suppliers/${supplierId}/ledger${query}`, who);
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details?: Body[] };
    return { code, ...details?.[0] };
  };
  const financeOf = async (batchId: string, who = owner): Promise<Body> =>
    (await read<{ finance: Body }>(`/batches/${batchId}/kpis`, who)).finance;
  const stockOf = async (farm: string, item = itemId, who = owner): Promise<Body | undefined> =>
    (await read<{ items: Body[] }>(`/inventory/stock?farmId=${farm}`, who)).items.find(
      (i) => i['itemId'] === item,
    );
  const eat = (batchId: string, kg: string, over: Body = {}, who = owner) =>
    as(who, 'post', `/batches/${batchId}/daily-records`).send({
      recordDate: TODAY,
      mortality: 0,
      feed: [{ itemId, qty: kg, qtyUnit: 'KG' }],
      ...over,
    });
  const balanced = (farm: string, who = owner) =>
    expectBooksBalance(world, farm, (batchId) => financeOf(batchId, who));
  /** Every payment of a supplier: what it settles and what is left is what was paid (INV-07). */
  const expectPaymentsAddUp = async (supplierId: string): Promise<void> => {
    const payments = await world.admin.payment.findMany({
      where: { supplierId },
      include: { allocations: true },
    });
    for (const p of payments) {
      const settled = p.allocations.reduce((n, a) => n + Number(a.amount), 0);
      expect(settled + Number(p.unallocated)).toBeCloseTo(p.cancelledAt ? 0 : Number(p.amount), 2);
    }
    for (const bill of await world.admin.purchase.findMany({
      where: { supplierId },
      include: { allocations: true },
    })) {
      expect(bill.allocations.reduce((n, a) => n + Number(a.amount), 0)).toBeCloseTo(Number(bill.paid), 2);
    }
  };

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager, accountant] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [worker, stranger, fifoOwner] = [await world.signUp(), await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarmId = (await world.create(owner, '/farms', FARM)).id;
    itemId = await newItem();
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.admin.tenant.update({
      where: { id: fifoOwner.tenantId },
      data: { settings: { costingMethod: 'FIFO' } },
    });
  }, 120_000);

  afterAll(() => world?.stop());

  describe('the ledger (FR-FIN-04, FR-FIN-08)', () => {
    it('has every bill and payment with the balance, and how old the debt is', async () => {
      const supplierId = await newSupplier({ openingBalance: '7800' });
      const old = await bought(supplierId, '10', '100', {
        purchaseDate: '2026-10-01',
        dueDate: '2026-10-31',
      });
      const part = await bought(supplierId, '20', '100', {
        purchaseDate: '2026-11-15',
        paymentStatus: 'PARTIAL',
        paidAmount: '500',
        paymentMethod: 'CASH',
        discount: '100',
      });
      const fresh = await bought(supplierId, '30', '100', { purchaseDate: TODAY, dueDate: '2027-01-15' });
      const cash = await bought(supplierId, '5', '100', { purchaseDate: TODAY, ...CASH });
      expect(old).toMatchObject({ paid: '0.00', due: '1000.00', paymentStatus: 'CREDIT' });
      expect(part).toMatchObject({ paid: '500.00', due: '1400.00', paymentStatus: 'PARTIAL' });
      expect(cash).toMatchObject({
        paid: '500.00',
        due: '0.00',
        paymentStatus: 'PAID',
        paymentMethod: 'CASH',
      });
      const book = await ledger(supplierId);
      expect(book).toMatchObject({
        supplierId,
        complete: true,
        openingBalance: '7800.00',
        openingDue: '7800.00',
        days0To30: '3000.00',
        days31To60: '1400.00',
        over60: '1000.00',
        advance: '0.00',
        overdue: '1000.00',
        balance: '13200.00',
        oldestDueOn: '2026-10-01',
      });
      expect(book.lines).toHaveLength(6);
      expect(book.lines[0]).toMatchObject({ balanceAfter: '13200.00' });
      expect(book.lines.slice(-3)).toMatchObject([
        { type: 'PAYMENT', amount: '-500.00', method: 'CASH', balanceAfter: '10200.00' },
        { type: 'PURCHASE', id: part.id, amount: '1900.00', discount: '100.00', balanceAfter: '10700.00' },
        { type: 'PURCHASE', id: old.id, amount: '1000.00', dueDate: '2026-10-31', balanceAfter: '8800.00' },
      ]);
      const first = (await as(owner, 'get', `/suppliers/${supplierId}/ledger?limit=4`).expect(200))
        .body as Body;
      const { nextCursor } = first['meta'] as { nextCursor: string };
      const rest = await ledger(supplierId, `?limit=4&cursor=${nextCursor}`);
      expect([...(first['data'] as { lines: Body[] }).lines, ...rest.lines]).toEqual(book.lines);
      const aging = await read<Body & { suppliers: Body[] }>('/suppliers/aging');
      expect(aging.suppliers.find((s) => s['supplierId'] === supplierId)).toMatchObject({
        balance: '13200.00',
        overdue: '1000.00',
      });
      // One farm: without the opening balance, which belongs to no farm.
      expect(await ledger(supplierId, '', accountant)).toMatchObject({
        complete: false,
        openingBalance: '0.00',
        balance: '5400.00',
      });
      expect(fresh.version).toBe(1);
      await expectPaymentsAddUp(supplierId);
    });

    it('lists what a payment settled, oldest debt first', async () => {
      const supplierId = await newSupplier({ openingBalance: '100' });
      const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
      const ids: string[] = [];
      for (const purchaseDate of dates) {
        ids.push((await bought(supplierId, '10', '100', { purchaseDate })).id);
      }
      const body = { id: uuid7() };
      const payment = await paid(supplierId, '5100', body);
      const settled = (payment['allocations'] as Body[]).map((a) => a['purchaseId']);
      expect(settled).toEqual([null, ...ids]);
      // Sent again: the same payment.
      expect(await paid(supplierId, '5100', body)).toEqual(payment);
    });

    it('settles the oldest debt first, and an advance pays the next bill', async () => {
      const supplierId = await newSupplier({ openingBalance: '100' });
      const a = await bought(supplierId, '10', '100', { purchaseDate: '2026-12-01' });
      const body = { id: uuid7() };
      const payment = await paid(supplierId, '1500', body);
      expect(payment).toMatchObject({
        partyType: 'SUPPLIER',
        direction: 'OUT',
        unallocated: '400.00',
        allocations: [
          { saleId: null, purchaseId: null, amount: '100.00' },
          { saleId: null, purchaseId: a.id, amount: '1000.00' },
        ],
      });
      expect(await purchase(a.id)).toMatchObject({ paid: '1000.00', due: '0.00', paymentStatus: 'PAID' });
      const next = { id: uuid7() };
      const b = await bought(supplierId, '10', '100', next);
      expect(b).toMatchObject({
        paid: '400.00',
        due: '600.00',
        paymentStatus: 'PARTIAL',
        paymentMethod: null,
      });
      // Sent again, although something is paid now: the same bill.
      expect(await bought(supplierId, '10', '100', next)).toEqual(b);
      expect(errorOf(await buy(supplierId, '11', '100', next).expect(409))).toMatchObject({
        code: 'DUPLICATE_CLIENT_ID',
      });
      const chosen = { allocations: [{ purchaseId: b.id, amount: '50' }] };
      await paid(supplierId, '50', chosen, accountant);
      expect(await purchase(b.id)).toMatchObject({ due: '550.00' });
      // The wrong payment is taken back: its bills are due again.
      await as(accountant, 'post', `/payments/${payment.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      expect(await purchase(a.id)).toMatchObject({ paid: '0.00', due: '1000.00', paymentStatus: 'CREDIT' });
      expect(await purchase(b.id)).toMatchObject({ paid: '50.00', due: '950.00', paymentStatus: 'PARTIAL' });
      expect(await ledger(supplierId)).toMatchObject({ balance: '2050.00' });
      await expectPaymentsAddUp(supplierId);
    });

    it('refuses what does not fit', async () => {
      const supplierId = await newSupplier({ openingBalance: '500' });
      const bill = await bought(supplierId, '1', '100');
      const problem = async (over: Body, amount = '10') =>
        errorOf(await pay(supplierId, amount, over).expect(400));
      expect(await problem({ direction: 'IN' })).toMatchObject({
        field: 'direction',
        issue: 'doesNotFitParty',
      });
      expect(await problem({ allocations: [{ saleId: bill.id, amount: '1' }] })).toMatchObject({
        field: 'allocations.0.saleId',
        issue: 'doesNotFitParty',
      });
      expect(await problem({ allocations: [{ purchaseId: uuid7(), amount: '1' }] })).toMatchObject({
        field: 'allocations.0.purchaseId',
        issue: 'nothingDue',
      });
      expect(await problem({ allocations: [{ purchaseId: bill.id, amount: '101' }] }, '200')).toMatchObject({
        issue: 'moreThanDue',
      });
      expect(await problem({ partyType: 'BUYER', direction: 'IN' })).toMatchObject({ field: 'partyId' });
      // Of the 500 from before the app 300 are paid, so it cannot have been less.
      await paid(supplierId, '300', { allocations: [{ purchaseId: null, amount: '300' }] });
      const edit = (openingBalance: string, version: number) =>
        as(owner, 'patch', `/suppliers/${supplierId}`).send({ openingBalance, version });
      expect(errorOf(await edit('299.99', 1).expect(400))).toMatchObject({ issue: 'belowPaid' });
      await edit('300', 1).expect(200);
      expect(await ledger(supplierId)).toMatchObject({ openingDue: '0.00', balance: '100.00' });
    });

    it('is for who may see the money', async () => {
      const supplierId = await newSupplier();
      for (const path of ['/suppliers/aging', `/suppliers/${supplierId}/ledger`]) {
        await as(accountant, 'get', path).expect(200);
        for (const who of [manager, worker]) await as(who, 'get', path).expect(403);
      }
      await as(stranger, 'get', `/suppliers/${supplierId}/ledger`).expect(404);
      await as(accountant, 'get', `/suppliers/${supplierId}/ledger?farmId=${otherFarmId}`).expect(404);
      expect(await read('/suppliers/aging', stranger)).toMatchObject({ suppliers: [], supplierCount: 0 });
    });
  });

  describe('a purchase that was wrong', () => {
    /** 100 kg at 50, and a second bill of 100 kg typed with a price of 5600 instead of 56. */
    async function mistyped(who = owner) {
      const [farm, supplierId] = [(await world.create(who, '/farms', FARM)).id, await newSupplier({}, who)];
      const item = await newItem(who);
      const over = (more: Body) => ({ farmId: farm, ...more });
      const line = (qty: string, unitPrice: string) => ({
        lines: [{ itemId: item, qty, qtyUnit: 'KG', unitPrice }],
      });
      await bought(supplierId, '100', '50', over(line('100', '50')), who);
      const wrong = await bought(
        supplierId,
        '100',
        '5600',
        over({ ...line('100', '5600'), purchaseDate: '2026-12-12' }),
        who,
      );
      const { id: batchId } = await world.batch(who, farm);
      const feed = (kg: string) => ({ feed: [{ itemId: item, qty: kg, qtyUnit: 'KG' }] });
      await eat(batchId, '150', feed('150'), who).expect(201);
      const again = () =>
        bought(supplierId, '100', '56', over({ ...line('100', '56'), purchaseDate: '2026-12-12' }), who);
      return { farm, supplierId, item, wrong, batchId, feed, again };
    }
    it('leaves the stock, the costs and the debt as if it had never been, and can be entered again', async () => {
      const t = await mistyped();
      // 150 kg at the average of 50 and 5600.
      expect(await financeOf(t.batchId)).toMatchObject({ feedCost: '423750.00' });
      const payment = await paid(t.supplierId, '8000', { farmId: t.farm });
      await cancelBill(t.wrong.id, manager).expect(403);
      await cancelBill(t.wrong.id, accountant).expect(403);
      await cancelBill(t.wrong.id, stranger).expect(404);
      const gone = (await cancelBill(t.wrong.id).expect(200)).body.data as Body;
      expect(gone).toMatchObject({
        cancelReason: 'দাম ভুল',
        cancelledBy: owner.userId,
        paid: '0.00',
        due: '0.00',
        total: '560000.00',
      });
      // The first bill is paid; what had gone into the wrong one is an advance again.
      expect(await read(`/payments/${payment.id}`)).toMatchObject({ unallocated: '3000.00' });
      expect(await ledger(t.supplierId)).toMatchObject({ balance: '-3000.00', advance: '3000.00' });
      expect(await stockOf(t.farm, t.item)).toMatchObject({ qtyOnHand: '-50.000' });
      await balanced(t.farm);

      const right = await t.again();
      expect(right).toMatchObject({ total: '5600.00', paid: '3000.00', due: '2600.00' });
      // 100 kg at 50 and 50 kg at 56.
      expect(await financeOf(t.batchId)).toMatchObject({ feedCost: '7800.00', costToDate: '47800.00' });
      expect(await stockOf(t.farm, t.item)).toMatchObject({ qtyOnHand: '50.000', value: '2800.00' });
      await balanced(t.farm);
      await expectPaymentsAddUp(t.supplierId);
      // Cancelling it once more changes nothing.
      expect((await cancelBill(t.wrong.id).expect(200)).body.data).toMatchObject({
        version: gone['version'],
      });
      await balanced(t.farm);
    });

    it('also when the farm works with FIFO', async () => {
      const t = await mistyped(fifoOwner);
      expect(await financeOf(t.batchId, fifoOwner)).toMatchObject({ feedCost: '285000.00' });
      await cancelBill(t.wrong.id, fifoOwner).expect(200);
      await balanced(t.farm, fifoOwner);
      await t.again();
      expect(await financeOf(t.batchId, fifoOwner)).toMatchObject({ feedCost: '7800.00' });
      await balanced(t.farm, fifoOwner);
    });

    it('takes back the payment that was written down with it', async () => {
      const supplierId = await newSupplier();
      const bill = await bought(supplierId, '10', '100', { farmId: otherFarmId, ...CASH });
      const [payment] = await read<Saved[]>(`/payments?supplierId=${supplierId}`);
      expect(payment).toMatchObject({
        purchaseId: bill.id,
        amount: '1000.00',
        method: 'CASH',
        unallocated: '0.00',
      });
      await cancelBill(bill.id).expect(200);
      expect(await read(`/payments/${payment?.id ?? ''}`)).toMatchObject({
        cancelReason: 'দাম ভুল',
        unallocated: '0.00',
      });
      const book = await ledger(supplierId);
      expect(book).toMatchObject({ balance: '0.00', advance: '0.00', lines: [] });
      await balanced(otherFarmId);
    });

    it('with everything that happened since: another bill, a correction, a loss', async () => {
      const farm = (await world.create(owner, '/farms', FARM)).id;
      const supplierId = await newSupplier();
      const { id: batchId } = await world.batch(owner, farm);
      const at = { farmId: farm };
      await bought(supplierId, '40', '50', { ...at, purchaseDate: '2026-12-10' });
      const wrong = await bought(supplierId, '100', '500', at);
      const entry = (await eat(batchId, '60').expect(201)).body.data as Saved;
      await bought(supplierId, '100', '60', { ...at, purchaseDate: '2026-12-20' });
      await as(owner, 'patch', `/daily-records/${entry.id}`)
        .send({ version: entry.version, feed: [{ itemId, qty: '45', qtyUnit: 'KG' }] })
        .expect(200);
      await as(owner, 'post', '/inventory/adjustments')
        .send({ farmId: farm, itemId, qty: '-10', reason: 'SPOILAGE', note: 'ভিজে গেছে' })
        .expect(201);
      await balanced(farm);
      await cancelBill(wrong.id).expect(200);
      await balanced(farm);
      // 40 + 100 − 45 − 10 kg are left.
      expect(await stockOf(farm)).toMatchObject({ qtyOnHand: '85.000' });
      const { feedCost } = await financeOf(batchId);
      expect(Number(feedCost)).toBeGreaterThan(45 * 50);
      expect(Number(feedCost)).toBeLessThan(45 * 60);
      // And the other way round: a bill from before the one that was cancelled.
      const [first] = await read<Saved[]>(`/inventory/purchases?farmId=${farm}&to=2026-12-10`).then((all) =>
        all.filter((p) => p['cancelledAt'] === null),
      );
      await cancelBill(first?.id ?? '').expect(200);
      await balanced(farm);
      expect(await stockOf(farm)).toMatchObject({ qtyOnHand: '45.000', value: '2700.00' });
      expect(await financeOf(batchId)).toMatchObject({ feedCost: '2700.00' });
    });

    it('stays right when people work at the same time', async () => {
      const farm = (await world.create(owner, '/farms', FARM)).id;
      const supplierId = await newSupplier();
      const batches = [await world.batch(owner, farm), await world.batch(owner, farm)];
      await bought(supplierId, '500', '50', { farmId: farm });
      const wrong = await bought(supplierId, '500', '80', { farmId: farm });
      const answers = await Promise.all([
        ...batches.map(({ id }) => eat(id, '30')),
        cancelBill(wrong.id),
        cancelBill(wrong.id),
        pay(supplierId, '20000', { farmId: farm }),
        ...batches.map(({ id }) => eat(id, '20', { recordDate: '2026-12-27' })),
      ]);
      expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 201, 201, 201, 201, 201]);
      await balanced(farm);
      await expectPaymentsAddUp(supplierId);
      expect(await stockOf(farm)).toMatchObject({ qtyOnHand: '400.000', value: '20000.00' });
      expect(await ledger(supplierId)).toMatchObject({ balance: '5000.00' });
      for (const { id } of batches) expect(await financeOf(id)).toMatchObject({ feedCost: '2500.00' });
    });
  });

  describe('on a phone (SyncProtocol §3)', () => {
    it('a payment to a supplier and the cancelling of a purchase go up and come down', async () => {
      const supplierId = await newSupplier();
      const bill = await bought(supplierId, '10', '100');
      const id = uuid7();
      const payload = {
        farmId,
        partyType: 'SUPPLIER',
        partyId: supplierId,
        direction: 'OUT',
        amount: '300',
        method: 'CASH',
        paidOn: TODAY,
      };
      const insert = (body: Body = {}) =>
        op(owner.tenantId, 'payment', 'INSERT', uuid7(), { ...payload, ...body });
      expect(await world.one(accountant, { ...insert(), id })).toMatchObject({
        status: 'APPLIED',
        serverRow: { id, allocations: [{ purchaseId: bill.id, amount: '300.00' }] },
      });
      expect(await world.one(accountant, insert({ partyId: uuid7() }))).toMatchObject({
        error: { code: 'PARENT_MISSING' },
      });
      const act = (who: Phone) =>
        world.one(who, op(owner.tenantId, 'purchase', 'ACTION', bill.id, { action: 'CANCEL', reason: 'x' }));
      expect(await act(manager)).toMatchObject({ error: { code: 'FORBIDDEN_ROLE' } });
      expect(await act(owner)).toMatchObject({ status: 'APPLIED' });
      const rows = new Map<string, Body>();
      let since: string | undefined;
      for (;;) {
        const page = await world.pull(owner, since, 500);
        for (const c of page.changes) rows.set(`${c.entity}:${c.id}`, c.row ?? {});
        if (!page.hasMore) break;
        since = page.nextToken;
      }
      expect(rows.get(`purchase:${bill.id}`)).toMatchObject({ cancelReason: 'x', due: '0.00' });
      expect(rows.get(`payment:${id}`)).toMatchObject({ unallocated: '300.00', allocations: [] });
    });
  });
});
