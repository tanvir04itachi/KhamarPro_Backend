import { uuid7 } from '../../src/shared';
import { runJobs } from '../helpers/jobs';
import { type Body, FARM, NOW, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/** B30 profit of a batch and the cash book (APIEndpoint §16.2, §16.3; FR-FIN-03, -06; AC-02; M-89, M-90, W-45, W-46). */
describe('Profit and cash book (B30) over HTTP', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let accountant: Phone;
  let worker: Phone;
  let stranger: Phone;
  let farmId: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch', path: string) =>
    world.call(who, method, path, who === stranger ? stranger.tenantId : owner.tenantId);
  const read = async <T = Body>(path: string, who = owner): Promise<T> =>
    (await as(who, 'get', path).expect(200)).body.data as T;
  const create = (path: string, body: Body): Promise<Saved> => world.create(owner, path, body);
  const newFarm = async (): Promise<string> => (await create('/farms', FARM)).id;
  const newBuyer = async (name = 'করিম আড়ত'): Promise<string> =>
    (await create('/buyers', { type: 'ARATDAR', name })).id;
  const newSupplier = async (): Promise<string> =>
    (await create('/suppliers', { type: 'FEED', name: 'রহমান ট্রেডার্স' })).id;
  const newFeed = async (): Promise<string> =>
    (await create('/inventory/items', { name: 'গ্রোয়ার', category: 'FEED', unit: 'KG', packSizeKg: '25' })).id;
  const buy = (
    farm: string,
    itemId: string,
    qty: string,
    unitPrice: string,
    over: Body = {},
    line: Body = {},
  ) =>
    newSupplier().then((supplierId) =>
      create('/inventory/purchases', {
        farmId: farm,
        supplierId,
        purchaseDate: '2026-12-01',
        lines: [{ itemId, qty, qtyUnit: 'KG', unitPrice, ...line }],
        paymentStatus: 'CREDIT',
        ...over,
      }),
    );
  const eat = (batchId: string, itemId: string, qty: string, over: Body = {}) =>
    create(`/batches/${batchId}/daily-records`, {
      recordDate: TODAY,
      mortality: 0,
      feed: [{ itemId, qty, qtyUnit: 'KG' }],
      ...over,
    });
  const spend = (farm: string, category: string, amount: string, over: Body = {}) =>
    create('/expenses', {
      farmId: farm,
      category,
      amount,
      expenseDate: TODAY,
      paymentMethod: 'CASH',
      ...over,
    });
  const sell = (batchId: string, buyerId: string, qtyUnits: number, over: Body = {}) =>
    create(`/batches/${batchId}/sales`, {
      buyerId,
      saleDate: TODAY,
      productType: 'LIVE_BIRD',
      qtyUnits,
      settlementWeightKg: String(qtyUnits * 2),
      pricingUnit: 'PER_KG',
      unitPrice: '135',
      ...over,
    });
  const close = (batchId: string, lost = 0) =>
    as(owner, 'post', `/batches/${batchId}/close`).send({ lost, reason: 'শেষ' }).expect(200);
  const profit = (batchId: string, query = ''): Promise<Body> => read(`/batches/${batchId}/profit${query}`);
  const shareOut = () => runJobs(world, 'expense-allocation');
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details?: Body[] };
    return { code, ...details?.[0] };
  };
  /** The costs add up, and are the cost of the batch in its other figures. */
  const expectCostsAddUp = async (batchId: string): Promise<void> => {
    const full = await profit(batchId);
    const total = Object.values(full['costs'] as Record<string, string>).reduce((n, a) => n + Number(a), 0);
    expect(total).toBeCloseTo(Number(full['totalCost']), 2);
    const { finance } = await read<{ finance: Body }>(`/batches/${batchId}/kpis`);
    expect(finance).toMatchObject({
      costToDate: full['totalCost'],
      breakEvenPricePerKg: full['breakEvenPricePerKg'],
    });
  };

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager, accountant] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [worker, stranger] = [await world.signUp(), await world.signUp()];
    farmId = await newFarm();
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
  }, 120_000);

  afterAll(() => world?.stop());
  afterEach(() => world.clock.set(NOW));

  describe('profit of a batch (FR-FIN-03)', () => {
    it('gives the figures of AC-02, and of AC-01 with them', async () => {
      const farm = await newFarm();
      const [itemId, buyerId] = [await newFeed(), await newBuyer()];
      const { id: batchId } = await world.batch(owner, farm, { startDate: '2026-11-23' });
      await buy(farm, itemId, '2880', '55');
      for (const recordDate of ['2026-12-12', '2026-12-16', '2026-12-20', '2026-12-24']) {
        await eat(batchId, itemId, '720', { recordDate, mortality: 10, lateReason: 'খাতা থেকে' });
      }
      await spend(farm, 'MEDICINE', '8000', { batchId });
      await spend(farm, 'LABOUR', '10000', { batchId });
      await spend(farm, 'OTHER', '7000', { batchId });
      await sell(batchId, buyerId, 960);
      await close(batchId);
      await shareOut();
      const full = await profit(batchId);
      expect(full).toMatchObject({
        batchId,
        status: 'CLOSED',
        mode: 'FULL',
        asOf: TODAY,
        estimated: false,
        revenue: '259200.00',
        costs: {
          DOC: '40000.00',
          FEED: '158400.00',
          MEDICINE: '8000.00',
          LABOUR: '10000.00',
          OTHER: '7000.00',
          ALLOCATED_OVERHEAD: '0.00',
        },
        totalCost: '223400.00',
        profit: '35800.00',
        liveWeightSoldKg: '1920.000',
        unitsSold: 960,
        costPerKg: '116.35',
        costPerBird: '232.71',
        breakEvenPricePerKg: '116.35',
        fcr: '1.50',
        livabilityPct: '96.00',
        epef: '365.7',
        dealerCreditMarkup: null,
        projection: null,
        sinceClosing: { costAtClosing: '223400.00', change: '0.00' },
      });
      await expectCostsAddUp(batchId);
    });

    it('leaves the common costs out with DIRECT, and shows them by category with FULL', async () => {
      const farm = await newFarm();
      const { id: batchId } = await world.batch(owner, farm, {
        extraCosts: [{ category: 'TRANSPORT', amount: '800' }],
      });
      const days = { periodFrom: TODAY, periodTo: TODAY };
      await spend(farm, 'ELECTRICITY', '2100', days);
      await spend(farm, 'TRANSPORT', '150.5', { batchId });
      await create(`/farms/${farm}/power-outages`, {
        startAt: '2026-12-27T05:00:00Z',
        endAt: '2026-12-27T08:00:00Z',
        generatorMinutes: 170,
        fuelCost: '440',
      });
      await shareOut();
      expect(await profit(batchId)).toMatchObject({
        estimated: true,
        costs: { DOC: '40000.00', TRANSPORT: '950.50', ALLOCATED_OVERHEAD: '2540.00' },
        allocatedOverhead: { ELECTRICITY: '2100.00', FUEL: '440.00' },
        totalCost: '43490.50',
        profit: '-43490.50',
        costPerKg: null,
        sinceClosing: null,
      });
      expect(await profit(batchId, '?mode=DIRECT')).toMatchObject({
        mode: 'DIRECT',
        costs: { ALLOCATED_OVERHEAD: '0.00' },
        allocatedOverhead: {},
        totalCost: '40950.50',
      });
      await expectCostsAddUp(batchId);
    });

    it('says what a running batch would bring at a price, and what credit cost (FR-DLR-09)', async () => {
      const farm = await newFarm();
      const [itemId, buyerId] = [await newFeed(), await newBuyer()];
      const { id: batchId } = await world.batch(owner, farm);
      // 50 bags at 3000 on credit, 2850 in cash; half of them eaten.
      await buy(farm, itemId, '50', '3000', {}, { qtyUnit: 'BAG', cashUnitPrice: '2850' });
      await eat(batchId, itemId, '625');
      await sell(batchId, buyerId, 100);
      const priced = '?pricePerKg=140';
      // Not weighed yet.
      expect(await profit(batchId, priced)).toMatchObject({ projection: null, costPerKg: null });
      await create(`/batches/${batchId}/samples`, {
        sampleDate: TODAY,
        sampleCount: 50,
        totalWeightKg: '100',
      });
      expect(await profit(batchId, priced)).toMatchObject({
        totalCost: '115000.00',
        profit: '-88000.00',
        costPerKg: '57.50',
        costPerBird: '115.00',
        dealerCreditMarkup: { amount: '3750.00', pct: '5.26' },
        projection: {
          pricePerKg: '140.00',
          biomassKg: '1800.000',
          revenue: '279000.00',
          profit: '164000.00',
        },
      });
      expect(await profit(batchId)).toMatchObject({ projection: null });
      await expectCostsAddUp(batchId);
    });

    it('shows what changed in the costs after the batch was closed (owner, 30 Dec 2026)', async () => {
      const farm = await newFarm();
      const itemId = await newFeed();
      const { id: batchId } = await world.batch(owner, farm);
      const electricity = { periodFrom: '2026-12-27', periodTo: '2026-12-28' };
      await spend(farm, 'ELECTRICITY', '1000', electricity);
      await buy(farm, itemId, '100', '50');
      await eat(batchId, itemId, '150', {
        negativeStockOverride: { reason: 'বিল পরে আসবে' },
      });
      await close(batchId, 1000);
      // The last shares of the common costs come seconds later and are no change.
      await shareOut();
      const before = await profit(batchId);
      expect(before).toMatchObject({
        totalCost: '48500.00',
        costPerKg: null,
        sinceClosing: { costAtClosing: '48500.00', change: '0.00', feed: '0.00', overhead: '0.00' },
      });
      // The bill of the other 50 kg, 10 dearer than the first; an expense; a second batch for the same power.
      await buy(farm, itemId, '100', '60', { purchaseDate: '2026-12-20' });
      await spend(farm, 'REPAIR', '300', { batchId });
      await world.batch(owner, farm);
      await shareOut();
      const after = await profit(batchId);
      const since = after['sinceClosing'] as Record<string, string>;
      expect(since).toMatchObject({ costAtClosing: '48500.00', health: '0.00', expenses: '300.00' });
      expect(since['feed']).toBe('500.00');
      expect(Number(since['overhead'])).toBeLessThan(0);
      const parts = ['feed', 'health', 'expenses', 'overhead'].reduce((n, k) => n + Number(since[k]), 0);
      expect(parts).toBeCloseTo(Number(since['change']), 2);
      expect(Number(after['totalCost']) - 48500).toBeCloseTo(Number(since['change']), 2);
      await expectCostsAddUp(batchId);
    });

    it('is for who may see the money of the farm', async () => {
      const { id: batchId } = await world.batch(owner, farmId);
      const { id: other } = await world.batch(owner, await newFarm());
      const path = `/batches/${batchId}/profit`;
      await as(accountant, 'get', path).expect(200);
      for (const who of [manager, worker]) await as(who, 'get', path).expect(403);
      await as(accountant, 'get', `/batches/${other}/profit`).expect(404);
      await as(stranger, 'get', path).expect(404);
      await as(owner, 'get', `/batches/${uuid7()}/profit`).expect(404);
      for (const query of ['mode=NET', 'pricePerKg=0', 'pricePerKg=abc', 'mode=']) {
        await as(owner, 'get', `${path}?${query}`).expect(400);
      }
    });
  });

  describe('the cash book of a farm (FR-FIN-06)', () => {
    const book = (farm: string, query = '', who = owner): Promise<Body & { lines: Body[] }> =>
      read(`/cashbook?farmId=${farm}${query}`, who);

    it('has all money with the balance after every line, per day and account', async () => {
      const farm = await newFarm();
      const itemId = await newFeed();
      const { id: batchId } = await world.batch(owner, farm, {
        startDate: '2026-12-01',
        extraCosts: [{ category: 'TRANSPORT', amount: '800' }],
      });
      const { code } = await read(`/batches/${batchId}`);
      const buyerId = await newBuyer();
      await sell(batchId, buyerId, 500, {
        saleDate: '2026-12-26',
        paymentReceived: { amount: '100000', method: 'CASH' },
      });
      await buy(farm, itemId, '100', '50', {
        purchaseDate: '2026-12-27',
        paymentStatus: 'PARTIAL',
        paidAmount: '2000',
        paymentMethod: 'BKASH',
      });
      world.clock.set('2026-12-27T19:00:01Z');
      const wage = await spend(farm, 'LABOUR', '1500', { expenseDate: '2026-12-27', reference: 'V-7' });
      await create(`/farms/${farm}/power-outages`, {
        // 00:30 on the 28th in Dhaka.
        startAt: '2026-12-27T18:30:00Z',
        fuelCost: '440',
      });
      world.clock.set('2026-12-27T19:00:02Z');
      const payment = { farmId: farm, partyType: 'BUYER', partyId: buyerId, direction: 'IN' };
      const late = await create('/payments', { ...payment, amount: '5000', method: 'BKASH', paidOn: TODAY });

      expect(await book(farm)).toMatchObject({
        farmId: farm,
        from: TODAY,
        to: TODAY,
        method: null,
        opening: '55700.00',
        received: '5000.00',
        spent: '440.00',
        closing: '60260.00',
        lines: [
          { type: 'FUEL', method: 'CASH', category: 'FUEL', amount: '-440.00', balanceAfter: '55260.00' },
          {
            type: 'BUYER_PAYMENT',
            id: late.id,
            party: 'করিম আড়ত',
            amount: '5000.00',
            balanceAfter: '60260.00',
          },
        ],
      });
      const month = await book(farm, '&from=2026-12-01');
      expect(month).toMatchObject({
        opening: '0.00',
        received: '105000.00',
        spent: '44740.00',
        closing: '60260.00',
        accounts: [
          { method: 'BKASH', received: '5000.00', spent: '2000.00', closing: '3000.00' },
          { method: 'CASH', received: '100000.00', spent: '42740.00', closing: '57260.00' },
        ],
        days: [
          { date: '2026-12-01', closing: '-40800.00' },
          { date: '2026-12-26', opening: '-40800.00', closing: '59200.00' },
          { date: '2026-12-27', spent: '3500.00', closing: '55700.00' },
          { date: TODAY, closing: '60260.00' },
        ],
      });
      expect(month.lines).toMatchObject([
        { type: 'PLACEMENT', id: batchId, batchCode: code, amount: '-40800.00' },
        { type: 'BUYER_PAYMENT', batchId, batchCode: code, amount: '100000.00' },
        { type: 'SUPPLIER_PAYMENT', party: 'রহমান ট্রেডার্স', method: 'BKASH', amount: '-2000.00' },
        { type: 'EXPENSE', id: wage.id, category: 'LABOUR', reference: 'V-7', balanceAfter: '55700.00' },
        {},
        {},
      ]);
      expect(await book(farm, '&from=2026-12-01&method=BKASH')).toMatchObject({
        method: 'BKASH',
        closing: '3000.00',
        lines: [{ balanceAfter: '-2000.00' }, { balanceAfter: '3000.00' }],
      });
      // What was cancelled is gone, also from the days before.
      await as(owner, 'post', `/expenses/${wage.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      await as(owner, 'post', `/payments/${late.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      expect(await book(farm)).toMatchObject({ opening: '57200.00', closing: '56760.00' });
    });

    it('leaves out animals that were not paid in cash, and other farms', async () => {
      const farm = await newFarm();
      const { id } = await world.batch(owner, farm);
      expect(await book(farm, '&from=2026-11-28')).toMatchObject({ closing: '-40000.00' });
      // A contract cannot be chosen yet; dealer credit needs a dealer and is no cash either.
      await world.admin.batch.update({ where: { id }, data: { fundingType: 'CONTRACT' } });
      await world.batch(owner, await newFarm());
      expect(await book(farm, '&from=2026-11-28')).toMatchObject({
        lines: [],
        closing: '0.00',
        accounts: [],
      });
    });

    it('is for who may see the money of the farm', async () => {
      const path = `/cashbook?farmId=${farmId}`;
      await as(accountant, 'get', path).expect(200);
      for (const who of [manager, worker]) await as(who, 'get', path).expect(403);
      await as(accountant, 'get', `/cashbook?farmId=${await newFarm()}`).expect(404);
      await as(stranger, 'get', path).expect(404);
      await as(owner, 'get', `/cashbook?farmId=${uuid7()}`).expect(404);
      const problem = async (query: string) =>
        errorOf(await as(owner, 'get', `/cashbook?${query}`).expect(400));
      expect(await problem('')).toMatchObject({ field: 'farmId' });
      expect(await problem(`farmId=${farmId}&date=2026-12-29`)).toMatchObject({ issue: 'inFuture' });
      expect(await problem(`farmId=${farmId}&from=2026-11-27`)).toMatchObject({ issue: 'tooLong' });
      expect(await problem(`farmId=${farmId}&method=DEALER_OFFSET`)).toMatchObject({ field: 'method' });
    });
  });
});
