import { JobRegistry } from '../../src/infrastructure/queue';
import { uuid7 } from '../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/** B28 sales, buyers and payments (APIEndpoint §15; FR-SAL-01..08, -12; AC-01, AC-06, AC-24). */
describe('Sales (B28) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let accountant: Phone;
  let worker: Phone;
  let nobody: Phone;
  let stranger: Phone;
  let farmId: string;
  let otherFarmId: string;
  /** 7 days, approved by an expert; and 5 days, approved by nobody. */
  let approved: string;
  let unapproved: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch', path: string, tenant = owner.tenantId) =>
    world.call(who, method, path, tenant);
  const read = async (path: string, who = owner): Promise<Body> =>
    (await as(who, 'get', path).expect(200)).body.data as Body;
  const list = async (path: string, who = owner): Promise<Saved[]> =>
    (await as(who, 'get', path).expect(200)).body.data as Saved[];
  const newBuyer = (body: Body = {}): Promise<Saved> =>
    world.create(owner, '/buyers', { type: 'PAIKAR', name: 'রহিম পাইকার', ...body });
  const newBatch = async (body: Body = {}, farm = farmId): Promise<string> =>
    (await world.batch(owner, farm, body)).id;
  const birds = (buyerId: string, over: Body = {}): Body => ({
    buyerId,
    saleDate: TODAY,
    productType: 'LIVE_BIRD',
    qtyUnits: 100,
    settlementWeightKg: '200',
    pricingUnit: 'PER_KG',
    unitPrice: '135',
    ...over,
  });
  const sell = (batchId: string, body: Body, who = owner) =>
    as(who, 'post', `/batches/${batchId}/sales`).send(body);
  const sold = async (batchId: string, body: Body, who = owner): Promise<Saved> =>
    (await sell(batchId, body, who).expect(201)).body.data as Saved;
  const cancel = (kind: 'sales' | 'payments', id: string, who = owner) =>
    as(who, 'post', `/${kind}/${id}/cancel`).send({ reason: 'ভুল লেখা' });
  const pay = (partyId: string, amount: string, over: Body = {}, who = owner) =>
    as(who, 'post', '/payments').send({
      farmId,
      partyType: 'BUYER',
      partyId,
      direction: 'IN',
      amount,
      method: 'CASH',
      paidOn: TODAY,
      ...over,
    });
  const paid = async (partyId: string, amount: string, over: Body = {}): Promise<Saved> =>
    (await pay(partyId, amount, over).expect(201)).body.data as Saved;
  const preflight = async (batchId: string, body: Body = {}, who = owner): Promise<Body> =>
    (await as(who, 'post', `/batches/${batchId}/sales/preflight`).send(body).expect(200)).body as Body;
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details: Body[] };
    return { code, ...details[0] };
  };
  const give = (batchId: string, productId: string, eventDate = '2026-12-25') =>
    as(owner, 'post', `/batches/${batchId}/health-events`)
      .send({ type: 'TREATMENT', eventDate, productId })
      .expect(201);
  const record = (batchId: string, body: Body) =>
    as(owner, 'post', `/batches/${batchId}/daily-records`)
      .send({ recordDate: TODAY, ...body })
      .expect(201);

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager, accountant] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [worker, nobody, stranger] = [await world.signUp(), await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarmId = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, nobody, 'MANAGER', []);
    const product = async (name: string, withdrawalDays: number, verified: boolean): Promise<string> => {
      const by = verified ? { verifiedBy: owner.userId, verifiedAt: new Date(NOW) } : {};
      const data = { id: uuid7(), type: 'MEDICINE' as const, name, withdrawalDays, ...by };
      return (await world.admin.product.create({ data: { ...data, withdrawalVerified: verified } })).id;
    };
    approved = await product('Approved medicine', 7, true);
    unapproved = await product('Unapproved medicine', 5, false);
  }, 180_000);

  afterEach(() => world.clock.set(NOW));
  afterAll(() => world?.stop());

  describe('recording a sale', () => {
    it('works out the amounts by the settlement weight and takes the birds out', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const body = birds(buyer.id, {
        qtyUnits: 480,
        farmWeightKg: '962.5',
        buyerWeightKg: '958',
        settlementWeightKg: '960',
        deductions: [
          { type: 'COMMISSION', amount: '1200' },
          { type: 'TRANSPORT', amount: '500' },
        ],
        vehicleNo: 'DHA-11',
        paymentReceived: { amount: '50000', method: 'BKASH', reference: '8N7' },
      });
      const sale = await sold(batchId, body);
      expect(sale).toMatchObject({
        farmId,
        batchId,
        buyerName: 'রহিম পাইকার',
        farmWeightKg: '962.500',
        buyerWeightKg: '958.000',
        settlementWeightKg: '960.000',
        grossAmount: '129600.00',
        deductionTotal: '1700.00',
        netAmount: '127900.00',
        paid: '50000.00',
        due: '77900.00',
        deductions: [
          { type: 'COMMISSION', amount: '1200.00' },
          { type: 'TRANSPORT', amount: '500.00' },
        ],
        populationAfter: 520,
        withdrawalUnverifiedConfirmed: false,
        cancelledAt: null,
      });
      expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({
        population: 520,
        soldUnits: 480,
        mortalityPct: '0.00',
        finance: { revenue: '127900.00', salesDue: '77900.00' },
      });
      const { populationAfter: _, ...stored } = sale;
      expect(await read(`/sales/${sale.id}`)).toEqual(stored);
      const [payment] = await list(`/payments?buyerId=${buyer.id}`);
      expect(payment).toMatchObject({
        amount: '50000.00',
        unallocated: '0.00',
        method: 'BKASH',
        reference: '8N7',
        paidOn: TODAY,
        saleId: sale.id,
        allocations: [{ saleId: sale.id, amount: '50000.00' }],
      });
    });

    it('ends a batch with the figures of AC-01', async () => {
      const [batchId, buyer] = [await newBatch({ startDate: '2026-11-23' }), await newBuyer()];
      for (const recordDate of ['2026-12-12', '2026-12-16', '2026-12-20', '2026-12-24']) {
        await record(batchId, {
          recordDate,
          lateReason: 'খাতা থেকে',
          mortality: 10,
          feed: [{ qty: '720', qtyUnit: 'KG' }],
        });
      }
      const over = { qtyUnits: 960, settlementWeightKg: '1920', isFinal: true };
      expect(await sold(batchId, birds(buyer.id, over))).toMatchObject({
        netAmount: '259200.00',
        populationAfter: 0,
        isFinal: true,
      });
      await as(owner, 'post', `/batches/${batchId}/close`)
        .send({ culls: 0, lost: 0, reason: 'সব বিক্রি' })
        .expect(200);
      expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({
        ageDays: 35,
        livabilityPct: '96.00',
        fcr: '1.50',
        epef: '365.7',
        soldUnits: 960,
        finance: { revenue: '259200.00' },
      });
      expect((await sell(batchId, birds(buyer.id)).expect(410)).body.error.code).toBe('BATCH_CLOSED');
      const [sale] = await list(`/sales?batchId=${batchId}`);
      expect((await cancel('sales', sale?.id ?? '').expect(410)).body.error.code).toBe('BATCH_CLOSED');
      // The money still comes in after the batch is over.
      expect(await paid(buyer.id, '259200')).toMatchObject({ unallocated: '0.00' });
    });

    it('sells no more birds than there are (BR-01)', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await record(batchId, { mortality: 50 });
      const res = await sell(batchId, birds(buyer.id, { qtyUnits: 951 })).expect(422);
      expect(errorOf(res)).toEqual({
        code: 'POPULATION_EXCEEDED',
        field: 'qtyUnits',
        issue: 'max',
        limit: 950,
      });
      await sold(batchId, birds(buyer.id, { qtyUnits: 950 }));
      // Nor may anybody die who was sold.
      await as(owner, 'post', `/batches/${batchId}/daily-records`)
        .send({ recordDate: '2026-12-27', mortality: 1 })
        .expect(422);
    });

    it('two sales at once never sell a bird twice', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const both = [1, 2].map(() => sell(batchId, birds(buyer.id, { qtyUnits: 600 })));
      expect((await Promise.all(both)).map((r) => r.status).sort()).toEqual([201, 422]);
      expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({ population: 400 });
    });

    it('by-products bring money, but no bird leaves', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer({ type: 'RETAIL' })];
      const litter = { buyerId: buyer.id, saleDate: TODAY, productType: 'LITTER', pricingUnit: 'PER_PIECE' };
      expect(await sold(batchId, { ...litter, qtyUnits: 40, unitPrice: '50' })).toMatchObject({
        netAmount: '2000.00',
        settlementWeightKg: null,
        populationAfter: 1000,
      });
      expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({
        soldUnits: 0,
        finance: { revenue: '2000.00' },
      });
    });

    it.each([
      [{ qtyUnits: undefined }, 'qtyUnits', 'required'],
      [{ settlementWeightKg: undefined }, 'settlementWeightKg', 'required'],
      [{ saleDate: '2026-12-29' }, 'saleDate', 'tooLate'],
      [{ saleDate: '2026-12-09' }, 'saleDate', 'beforePlacement'],
      [{ productType: 'LIVE_FISH' }, 'productType', 'otherSpecies'],
      [{ buyerId: uuid7() }, 'buyerId', 'notFound'],
      [{ deductions: [{ type: 'TOLL', amount: '27000.01' }] }, 'deductions', 'moreThanGross'],
      [{ paymentReceived: { amount: '27000.01', method: 'CASH' } }, 'paymentReceived.amount', 'moreThanNet'],
    ])('refuses %j', async (over, field, issue) => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const res = await sell(batchId, birds(buyer.id, over)).expect(400);
      expect(errorOf(res)).toMatchObject({ code: 'VALIDATION_FAILED', field, issue });
      expect(await list(`/sales?batchId=${batchId}`)).toEqual([]);
      expect(await list(`/payments?buyerId=${buyer.id}`)).toEqual([]);
    });

    it.each([
      { channel: 'CONTRACT' },
      { channel: 'DEALER_BUYBACK' },
      { channel: 'DEALER_BUYBACK', dealerLinkId: uuid7() },
      { dealerLinkId: uuid7() },
      { dealerEntryId: uuid7() },
      { unitPrice: '0' },
      { paymentReceived: { amount: '1', method: 'DEALER_OFFSET' } },
      { withdrawalOverride: {} },
    ])('does not know %j', async (over) => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const res = await sell(batchId, birds(buyer.id, over)).expect(400);
      expect(errorOf(res)).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('the same sale sent again is one sale, other content is refused', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const body = birds(buyer.id, { id: uuid7(), paymentReceived: { amount: '1000', method: 'CASH' } });
      const first = await sold(batchId, body);
      expect(await sold(batchId, body)).toEqual(first);
      expect(await list(`/payments?buyerId=${buyer.id}`)).toHaveLength(1);
      for (const over of [
        { qtyUnits: 101 },
        { paymentReceived: { amount: '1001', method: 'CASH' } },
        { paymentReceived: null },
      ]) {
        const res = await sell(batchId, { ...body, ...over }).expect(409);
        expect(errorOf(res)).toMatchObject({ code: 'DUPLICATE_CLIENT_ID' });
      }
      const elsewhere = await sell(await newBatch(), body).expect(409);
      expect(errorOf(elsewhere)).toMatchObject({ code: 'DUPLICATE_CLIENT_ID' });
    });
  });

  describe('withdrawal periods (BR-04, FR-SAL-07)', () => {
    const work = async (): Promise<void> => {
      for (;;) {
        const jobs = await world.admin.jobOutbox.findMany({
          where: { queue: 'alert-eval' },
          orderBy: { id: 'asc' },
        });
        if (jobs.length === 0) return;
        await world.admin.jobOutbox.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
        for (const job of jobs) await world.service(JobRegistry).run('alert-eval', job.payload);
      }
    };
    const conflicts = async (batchId: string): Promise<Body[]> => {
      await work();
      const rows = await world.admin.alert.findMany({ where: { batchId, type: 'WITHDRAWAL_CONFLICT' } });
      return rows.map(({ severity, status, resolution, params }) => ({
        severity,
        status,
        resolution,
        params,
      }));
    };
    const reason = { withdrawalOverride: { reason: 'ভেটের লিখিত অনুমতি আছে' } };

    it('only the owner sells within an approved period, with a reason (AC-06)', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await give(batchId, approved);
      const refusal = {
        code: 'WITHDRAWAL_PERIOD_ACTIVE',
        field: 'saleDate',
        issue: 'withdrawal',
        blockedUntil: '2027-01-01',
        products: ['Approved medicine'],
      };
      for (const who of [manager, owner]) {
        expect(errorOf(await sell(batchId, birds(buyer.id), who).expect(422))).toEqual(refusal);
      }
      for (const who of [manager, accountant]) {
        const res = await sell(batchId, birds(buyer.id, reason), who).expect(403);
        expect(errorOf(res)).toMatchObject({
          code: 'FORBIDDEN_ROLE',
          capability: 'sale.override_withdrawal',
        });
      }
      expect(await list(`/sales?batchId=${batchId}`)).toEqual([]);
      expect(await sold(batchId, birds(buyer.id, reason))).toMatchObject({
        withdrawalOverrideReason: reason.withdrawalOverride.reason,
        withdrawalOverrideBy: owner.userId,
        withdrawalBlockedUntil: '2027-01-01',
      });
      // Eggs are food too; litter is not.
      const eggs = { productType: 'EGG', qtyUnits: 100, pricingUnit: 'PER_PIECE', unitPrice: '10' };
      expect(errorOf(await sell(batchId, birds(buyer.id, eggs)).expect(422))).toEqual(refusal);
      await sold(batchId, birds(buyer.id, { ...eggs, productType: 'LITTER' }), manager);
    });

    it('the day after the period needs no reason, and none is kept', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await give(batchId, approved, '2026-12-20');
      const body = birds(buyer.id, { saleDate: '2026-12-27', ...reason });
      expect(await sold(batchId, body)).toMatchObject({ withdrawalOverrideReason: 'ভেটের লিখিত অনুমতি আছে' });
      expect(await sold(batchId, birds(buyer.id, reason))).toMatchObject({
        withdrawalOverrideReason: null,
        withdrawalBlockedUntil: null,
      });
    });

    it('medicines nobody approved need a confirmation, which is kept (AC-24)', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await give(batchId, unapproved);
      expect(errorOf(await sell(batchId, birds(buyer.id)).expect(400))).toEqual({
        code: 'VALIDATION_FAILED',
        field: 'withdrawalUnverifiedConfirmed',
        issue: 'required',
        products: ['Unapproved medicine'],
      });
      const res = await sell(batchId, birds(buyer.id, { withdrawalUnverifiedConfirmed: true })).expect(201);
      expect(res.body.data).toMatchObject({ withdrawalUnverifiedConfirmed: true });
      expect(res.body.warnings).toMatchObject([{ code: 'WITHDRAWAL_NOT_VERIFIED' }]);
      expect(await conflicts(batchId)).toEqual([]);
    });

    it('the preflight tells all of it and saves no sale (M-82)', async () => {
      const batchId = await newBatch();
      const free = {
        batchId,
        saleDate: TODAY,
        productType: 'LIVE_BIRD',
        population: 1000,
        populationAfter: null,
        populationExceeded: false,
        withdrawal: { blocked: false, blockedUntil: null, needsVetConfirmation: false, products: [] },
      };
      const empty = await preflight(batchId, {}, manager);
      expect(empty).toMatchObject({ data: { ...free, mayOverride: false } });
      expect(empty['warnings'] ?? []).toEqual([]);
      expect(await preflight(batchId, { qtyUnits: 400 })).toMatchObject({
        data: { populationAfter: 600, populationExceeded: false, mayOverride: true },
      });
      expect(await preflight(batchId, { qtyUnits: 1001 })).toMatchObject({
        data: { populationAfter: 0, populationExceeded: true },
      });
      expect(await conflicts(batchId)).toEqual([]);
      await give(batchId, unapproved);
      await give(batchId, approved);
      expect(await preflight(batchId)).toMatchObject({
        data: { withdrawal: { blocked: true, blockedUntil: '2027-01-01', needsVetConfirmation: true } },
        warnings: [{ code: 'WITHDRAWAL_NOT_VERIFIED' }],
      });
      expect(await preflight(batchId, { productType: 'LITTER' })).toMatchObject({
        data: { withdrawal: null, populationAfter: 1000 },
      });
      expect(await list(`/sales?batchId=${batchId}`)).toEqual([]);
      expect(await conflicts(batchId)).toHaveLength(1);
    });

    it('a refused sale raises one alert, which ends with the period', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await give(batchId, approved);
      expect(await conflicts(batchId)).toEqual([]);
      await sell(batchId, birds(buyer.id), manager).expect(422);
      const params = { date: TODAY, blockedUntil: '2027-01-01', products: ['Approved medicine'] };
      expect(await conflicts(batchId)).toEqual([
        { severity: 'CRITICAL', status: 'OPEN', resolution: null, params },
      ]);
      await sell(batchId, birds(buyer.id, reason), manager).expect(403);
      expect(await conflicts(batchId)).toHaveLength(1);

      world.clock.set('2027-01-02T04:00:00Z');
      const { tenantId } = owner;
      await world.service(JobRegistry).run('alert-eval', { kind: 'BATCH', tenantId, batchId });
      expect(await conflicts(batchId)).toMatchObject([{ status: 'RESOLVED', resolution: 'CLEARED' }]);
    });
  });

  describe('payments and what buyers owe (FR-SAL-02, -06)', () => {
    const dues = (buyerId: string, query = '', who = owner): Promise<Body> =>
      read(`/buyers/${buyerId}/ledger${query}`, who);

    it('settles the oldest debt first; the rest is an advance for the next sale', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer({ openingBalance: '5000' })];
      const first = await sold(batchId, birds(buyer.id, { saleDate: '2026-12-26' }));
      const second = await sold(batchId, birds(buyer.id));
      expect(await dues(buyer.id)).toMatchObject({
        balance: '59000.00',
        openingDue: '5000.00',
        days0To30: '54000.00',
        advance: '0.00',
      });
      const payment = await paid(buyer.id, '40000');
      expect(payment).toMatchObject({
        partyId: buyer.id,
        partyName: 'রহিম পাইকার',
        unallocated: '0.00',
        saleId: null,
      });
      expect(payment['allocations']).toEqual(
        expect.arrayContaining([
          { saleId: null, purchaseId: null, amount: '5000.00' },
          { saleId: first.id, purchaseId: null, amount: '27000.00' },
          { saleId: second.id, purchaseId: null, amount: '8000.00' },
        ]),
      );
      expect(await read(`/sales/${second.id}`)).toMatchObject({ paid: '8000.00', due: '19000.00' });
      expect(await paid(buyer.id, '30000')).toMatchObject({ unallocated: '11000.00' });
      expect(await dues(buyer.id)).toMatchObject({ balance: '-11000.00', advance: '11000.00' });
      const third = await sold(
        batchId,
        birds(buyer.id, { paymentReceived: { amount: '20000', method: 'NAGAD' } }),
      );
      expect(third).toMatchObject({ paid: '27000.00', due: '0.00' });
      expect(await dues(buyer.id)).toMatchObject({ balance: '-4000.00', advance: '4000.00' });
    });

    it('two payments at once never pay a sale twice', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const sale = await sold(batchId, birds(buyer.id));
      const both = await Promise.all([1, 2].map(() => pay(buyer.id, '20000')));
      expect(both.map((r) => r.status)).toEqual([201, 201]);
      const left = both.map((r) => (r.body.data as Saved)['unallocated']).sort();
      expect(left).toEqual(['0.00', '13000.00']);
      expect(await read(`/sales/${sale.id}`)).toMatchObject({ paid: '27000.00', due: '0.00' });
    });

    it('takes the sales the member chose', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const old = await sold(batchId, birds(buyer.id, { saleDate: '2026-12-26' }));
      const recent = await sold(batchId, birds(buyer.id));
      const id = uuid7();
      const allocations = [{ saleId: recent.id, amount: '10000' }];
      const payment = await paid(buyer.id, '15000', { id, allocations });
      expect(payment).toMatchObject({
        unallocated: '5000.00',
        allocations: [{ saleId: recent.id, amount: '10000.00' }],
      });
      expect(await read(`/sales/${old.id}`)).toMatchObject({ due: '27000.00' });
      expect(await paid(buyer.id, '15000', { id, allocations })).toEqual(payment);
      for (const over of [{ allocations: [] }, { allocations, method: 'BANK' }]) {
        const res = await pay(buyer.id, '15000', { id, ...over }).expect(409);
        expect(errorOf(res)).toMatchObject({ code: 'DUPLICATE_CLIENT_ID' });
      }
      const wrong: [Body[], string, string][] = [
        [[{ saleId: recent.id, amount: '17000.01' }], 'allocations.0.amount', 'moreThanDue'],
        [[{ saleId: old.id, amount: '20001' }], 'allocations', 'moreThanAmount'],
        [[{ saleId: null, amount: '1' }], 'allocations.0.saleId', 'nothingDue'],
        [[{ saleId: uuid7(), amount: '1' }], 'allocations.0.saleId', 'nothingDue'],
      ];
      for (const [parts, field, issue] of wrong) {
        const res = await pay(buyer.id, '20000', { allocations: parts }).expect(400);
        expect(errorOf(res)).toMatchObject({ field, issue });
      }
    });

    it('a cancelled sale gives back the birds, and other payments become an advance', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const sale = await sold(
        batchId,
        birds(buyer.id, { paymentReceived: { amount: '7000', method: 'CASH' } }),
      );
      const later = await paid(buyer.id, '12000');
      expect(await read(`/sales/${sale.id}`)).toMatchObject({ paid: '19000.00', due: '8000.00' });
      const cancelled = (await cancel('sales', sale.id).expect(200)).body.data as Saved;
      expect(cancelled).toMatchObject({
        cancelledBy: owner.userId,
        cancelReason: 'ভুল লেখা',
        paid: '0.00',
        due: '0.00',
        netAmount: '27000.00',
        populationAfter: 1000,
      });
      expect((await cancel('sales', sale.id).expect(200)).body.data).toEqual(cancelled);
      expect(await read(`/payments/${later.id}`)).toMatchObject({ unallocated: '12000.00', allocations: [] });
      const [received] = (await list(`/payments?buyerId=${buyer.id}`)).filter((p) => p['saleId']);
      expect(received).toMatchObject({ unallocated: '0.00', cancelReason: 'ভুল লেখা', allocations: [] });
      expect(await read(`/batches/${batchId}/kpis`)).toMatchObject({
        population: 1000,
        soldUnits: 0,
        finance: { revenue: '0.00', salesDue: '0.00' },
      });
      expect(await dues(buyer.id)).toMatchObject({ balance: '-12000.00', lines: [{ type: 'PAYMENT' }] });
      // Written again, correctly: the advance pays for it.
      expect(await sold(batchId, birds(buyer.id))).toMatchObject({ paid: '12000.00', due: '15000.00' });
    });

    it('after a cancelled payment the sale is owed again', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer({ openingBalance: '1000' })];
      const sale = await sold(batchId, birds(buyer.id));
      const payment = await paid(buyer.id, '30000');
      expect(await dues(buyer.id)).toMatchObject({ balance: '-2000.00' });
      const res = await cancel('payments', payment.id).expect(200);
      expect(res.body.data).toMatchObject({ unallocated: '0.00', allocations: [], amount: '30000.00' });
      expect((await cancel('payments', payment.id).expect(200)).body.data).toEqual(res.body.data);
      expect(await read(`/sales/${sale.id}`)).toMatchObject({ paid: '0.00', due: '27000.00' });
      expect(await dues(buyer.id)).toMatchObject({ balance: '28000.00', openingDue: '1000.00' });
    });

    it('the ledger adds up line by line, page by page', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer({ openingBalance: '1000' })];
      const early = await sold(
        batchId,
        birds(buyer.id, { saleDate: '2026-12-20', settlementWeightKg: '100' }),
      );
      const payment = await paid(buyer.id, '5000', { paidOn: '2026-12-20', method: 'BANK', reference: 'T1' });
      const late = await sold(batchId, birds(buyer.id));
      const path = `/buyers/${buyer.id}/ledger`;
      const page = (await as(owner, 'get', `${path}?limit=2`).expect(200)).body;
      expect(page.data).toMatchObject({
        buyerName: 'রহিম পাইকার',
        asOf: TODAY,
        complete: true,
        openingBalance: '1000.00',
        balance: '36500.00',
      });
      expect(page.data.lines).toMatchObject([
        {
          type: 'SALE',
          id: late.id,
          date: TODAY,
          amount: '27000.00',
          balanceAfter: '36500.00',
          qtyUnits: 100,
        },
        {
          type: 'PAYMENT',
          id: payment.id,
          date: '2026-12-20',
          amount: '-5000.00',
          balanceAfter: '9500.00',
          method: 'BANK',
          reference: 'T1',
          productType: null,
        },
      ]);
      const next = (await as(owner, 'get', `${path}?limit=2&cursor=${page.meta.nextCursor}`).expect(200))
        .body;
      expect(next.data.lines).toMatchObject([{ id: early.id, amount: '13500.00', balanceAfter: '14500.00' }]);
      expect(next.meta.nextCursor).toBeNull();
      await as(owner, 'get', `${path}?cursor=bm9wZQ`).expect(400);
    });

    it('one farm is one cash box, and a member of some farms sees only theirs', async () => {
      const buyer = await newBuyer({ openingBalance: '1000' });
      const [here, there] = [await newBatch(), await newBatch({}, otherFarmId)];
      await sold(here, birds(buyer.id));
      const away = await sold(there, birds(buyer.id, { settlementWeightKg: '100' }));
      const payment = await paid(buyer.id, '30000');
      // The opening balance and the sale of this farm; the other farm is still owed its money.
      expect(payment).toMatchObject({ unallocated: '2000.00' });
      expect(await read(`/sales/${away.id}`)).toMatchObject({ due: '13500.00' });
      expect(await dues(buyer.id)).toMatchObject({ balance: '11500.00', complete: true });

      const seen = await dues(buyer.id, '', accountant);
      expect(seen).toMatchObject({ balance: '-2000.00', complete: false, openingBalance: '0.00' });
      expect(seen['lines']).toMatchObject([
        { type: 'PAYMENT', amount: '-29000.00', balanceAfter: '-2000.00' },
        { type: 'SALE', amount: '27000.00' },
      ]);
      expect(await dues(buyer.id, `?farmId=${otherFarmId}`)).toMatchObject({ balance: '13500.00' });
      await as(accountant, 'get', `/buyers/${buyer.id}/ledger?farmId=${otherFarmId}`).expect(404);
      await as(accountant, 'get', `/sales/${away.id}`).expect(404);
      await sell(there, birds(buyer.id), accountant).expect(404);
      await pay(buyer.id, '1', { farmId: otherFarmId }, accountant).expect(404);
      expect(await list(`/sales?buyerId=${buyer.id}`, accountant)).toHaveLength(1);
      expect(await list(`/sales?buyerId=${buyer.id}`)).toHaveLength(2);
    });

    it('sorts all buyers by what they owe, with its age (W-41)', async () => {
      const person = await world.signUp();
      const make = (path: string, body: Body) => world.create(person, path, body);
      const farm = (await make('/farms', FARM)).id;
      const { id } = await world.batch(person, farm, { startDate: '2026-10-01' });
      const buyer = async (name: string, openingBalance = '0') =>
        (await make('/buyers', { type: 'ARATDAR', name, openingBalance })).id;
      const [a, b, c] = [await buyer('A'), await buyer('B', '500'), await buyer('C')];
      const days = { '2026-10-28': '1', '2026-10-29': '2', '2026-11-27': '4', '2026-11-28': '8' };
      for (const [saleDate, settlementWeightKg] of Object.entries(days)) {
        await make(
          `/batches/${id}/sales`,
          birds(a, { saleDate, settlementWeightKg, qtyUnits: 1, unitPrice: '100' }),
        );
      }
      const payment = { partyType: 'BUYER', direction: 'IN', method: 'CASH', paidOn: TODAY };
      await make('/payments', { ...payment, farmId: farm, partyId: c, amount: '300' });
      const aging = (await world.call(person, 'get', '/buyers/aging', person.tenantId).expect(200)).body.data;
      const zero = {
        openingDue: '0.00',
        days0To30: '0.00',
        days31To60: '0.00',
        over60: '0.00',
        advance: '0.00',
      };
      expect(aging).toMatchObject({
        asOf: TODAY,
        complete: true,
        buyerCount: 3,
        buyers: [
          {
            ...zero,
            buyerId: a,
            buyerName: 'A',
            balance: '1500.00',
            days0To30: '800.00',
            days31To60: '600.00',
            over60: '100.00',
          },
          { ...zero, buyerId: b, balance: '500.00', openingDue: '500.00' },
          { ...zero, buyerId: c, balance: '-300.00', advance: '300.00' },
        ],
        totals: { balance: '1700.00', days0To30: '800.00', openingDue: '500.00', advance: '300.00' },
      });
    });

    it('an opening balance cannot fall below what was paid of it', async () => {
      const buyer = await newBuyer({ openingBalance: '5000' });
      await paid(buyer.id, '2000');
      const change = (openingBalance: string) =>
        as(owner, 'patch', `/buyers/${buyer.id}`).send({ openingBalance, version: 1 });
      expect(errorOf(await change('1999.99').expect(400))).toMatchObject({ issue: 'belowPaid' });
      expect((await change('2000').expect(200)).body.data).toMatchObject({ openingBalance: '2000.00' });
      expect(await dues(buyer.id)).toMatchObject({ balance: '0.00' });
      await change('9').expect(409);
    });

    it('refuses other parties, the future and unknown buyers', async () => {
      const buyer = await newBuyer();
      for (const over of [
        { partyType: 'SUPPLIER' },
        { direction: 'OUT' },
        { method: 'DEALER_OFFSET' },
        { paidOn: '2026-12-29' },
        { partyId: uuid7() },
        { amount: '0' },
      ]) {
        expect(errorOf(await pay(buyer.id, '100', over).expect(400))).toMatchObject({
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  describe('roles and tenants', () => {
    it('a manager sells but sees no money unless allowed; only owner and accountant cancel', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const sale = await sold(batchId, birds(buyer.id), manager);
      const money = ['unitPrice', 'grossAmount', 'deductionTotal', 'netAmount', 'paid', 'due'];
      for (const field of money) expect(sale).not.toHaveProperty(field);
      expect(sale).toMatchObject({ settlementWeightKg: '200.000', populationAfter: 900 });
      const [shown] = await list(`/sales?batchId=${batchId}`, manager);
      for (const field of money) expect(shown).not.toHaveProperty(field);
      const kpis = await read(`/batches/${batchId}/kpis`, manager);
      expect(kpis).not.toHaveProperty('finance');
      expect(await read(`/buyers/${buyer.id}`, manager)).not.toHaveProperty('openingBalance');
      await cancel('sales', sale.id, manager).expect(403);
      await pay(buyer.id, '1', {}, manager).expect(403);
      for (const path of ['/payments', '/buyers/aging', `/buyers/${buyer.id}/ledger`]) {
        await as(manager, 'get', path).expect(403);
      }
      const payment = (await pay(buyer.id, '1', {}, accountant).expect(201)).body.data as Saved;
      await cancel('payments', payment.id, accountant).expect(200);
      await cancel('sales', sale.id, accountant).expect(200);
    });

    it('a worker neither sells nor sees sales', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await sell(batchId, birds(buyer.id), worker).expect(403);
      await as(worker, 'post', `/batches/${batchId}/sales/preflight`).send({}).expect(403);
      for (const path of ['/sales', '/buyers', '/payments']) await as(worker, 'get', path).expect(403);
    });

    it('nothing reaches another tenant', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const sale = await sold(batchId, birds(buyer.id));
      const payment = await paid(buyer.id, '10');
      const own = stranger.tenantId;
      for (const path of [`/sales/${sale.id}`, `/buyers/${buyer.id}`, `/payments/${payment.id}`]) {
        await as(stranger, 'get', path, own).expect(404);
        await as(stranger, 'get', path).expect(403);
      }
      await as(stranger, 'get', `/buyers/${buyer.id}/ledger`, own).expect(404);
      await as(stranger, 'post', `/sales/${sale.id}/cancel`, own).send({ reason: 'x' }).expect(404);
      for (const path of ['/sales', '/buyers', '/payments']) {
        expect((await as(stranger, 'get', path, own).expect(200)).body.data).toEqual([]);
      }
    });

    it('a member without any farm sees no sale and sells nothing', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      const sale = await sold(batchId, birds(buyer.id));
      expect(await list('/sales', nobody)).toEqual([]);
      await as(nobody, 'get', `/sales/${sale.id}`).expect(404);
      await sell(batchId, birds(buyer.id), nobody).expect(404);
      const { changes } = await world.pull(nobody, undefined, 500);
      expect(changes.filter((c) => c.entity === 'sale' || c.entity === 'payment')).toEqual([]);
    });
  });

  it('lists sales newest first, page by page, by day', async () => {
    const [batchId, buyer] = [await newBatch(), await newBuyer()];
    const ids: string[] = [];
    for (const saleDate of ['2026-12-25', '2026-12-26', '2026-12-26', '2026-12-27']) {
      ids.push((await sold(batchId, birds(buyer.id, { saleDate }))).id);
    }
    const [first = '', x = '', y = '', last = ''] = ids;
    // On the same day the ids decide.
    const sorted = [last, ...[x, y].sort().reverse(), first];
    const path = `/sales?batchId=${batchId}`;
    expect((await list(path)).map((s) => s.id)).toEqual(sorted);
    const page = (await as(owner, 'get', `${path}&limit=3`).expect(200)).body;
    const rest = (await as(owner, 'get', `${path}&limit=3&cursor=${page.meta.nextCursor}`).expect(200)).body;
    expect([...page.data, ...rest.data].map((s: Saved) => s.id)).toEqual(sorted);
    expect(await list(`${path}&from=2026-12-26&to=2026-12-26`)).toHaveLength(2);
    expect(await list(`/sales?farmId=${otherFarmId}&batchId=${batchId}`)).toEqual([]);
  });

  describe('from the phone', () => {
    it('a buyer, a sale and a payment made offline arrive in one push', async () => {
      const batchId = await newBatch();
      const [buyerId, saleId, paymentId] = [uuid7(), uuid7(), uuid7()];
      let page = await world.pull(accountant, undefined, 500);
      while (page.hasMore) page = await world.pull(accountant, page.nextToken, 500);
      const since = page.nextToken;
      const sale = { batchId, ...birds(buyerId), clientCreatedAt: '2026-12-27T18:30:00Z' };
      const payment = {
        farmId,
        partyType: 'BUYER',
        partyId: buyerId,
        direction: 'IN',
        amount: '10000',
        method: 'CASH',
        paidOn: TODAY,
      };
      const ops = [
        op(owner.tenantId, 'buyer', 'INSERT', buyerId, { type: 'PAIKAR', name: 'করিম' }),
        op(owner.tenantId, 'sale', 'INSERT', saleId, sale),
        op(owner.tenantId, 'payment', 'INSERT', paymentId, payment),
      ];
      const results = await world.push(accountant, ops);
      expect(results.map((r) => r.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
      expect(results[1]?.serverRow).toMatchObject({ id: saleId, netAmount: '27000.00' });
      expect(results[2]?.serverRow).toMatchObject({ allocations: [{ saleId, amount: '10000.00' }] });
      const { changes } = await world.pull(accountant, since, 500);
      const row = (entity: string) => changes.find((c) => c.entity === entity)?.row;
      expect(row('buyer')).toMatchObject({ id: buyerId, name: 'করিম' });
      expect(row('sale')).toMatchObject({ id: saleId, paid: '10000.00', due: '17000.00' });
      expect(row('payment')).toMatchObject({ id: paymentId, unallocated: '0.00' });

      const cancelOp = op(owner.tenantId, 'sale', 'ACTION', saleId, { action: 'CANCEL', reason: 'ভুল' });
      expect(await world.one(accountant, cancelOp)).toMatchObject({ status: 'APPLIED' });
      expect(await read(`/sales/${saleId}`)).toMatchObject({ cancelReason: 'ভুল' });
      const undo = op(owner.tenantId, 'payment', 'ACTION', paymentId, { action: 'CANCEL', reason: 'ভুল' });
      expect(await world.one(accountant, undo)).toMatchObject({ status: 'APPLIED' });
      const other = op(owner.tenantId, 'payment', 'ACTION', paymentId, { action: 'EDIT' });
      expect(await world.one(accountant, other)).toMatchObject({
        status: 'REJECTED',
        error: { code: 'VALIDATION_FAILED' },
      });
    });

    it('waits for a buyer who has not arrived', async () => {
      const batchId = await newBatch();
      const sale = op(owner.tenantId, 'sale', 'INSERT', uuid7(), { batchId, ...birds(uuid7()) });
      expect(await world.one(owner, sale)).toMatchObject({
        error: { code: 'PARENT_MISSING', details: [{ field: 'buyerId', issue: 'notFound' }] },
      });
    });

    it('refuses a sale within a withdrawal period, and still tells the alerts', async () => {
      const [batchId, buyer] = [await newBatch(), await newBuyer()];
      await give(batchId, approved);
      await world.admin.jobOutbox.deleteMany({});
      const sale = op(owner.tenantId, 'sale', 'INSERT', uuid7(), { batchId, ...birds(buyer.id) });
      expect(await world.one(manager, sale)).toMatchObject({
        status: 'REJECTED',
        error: { code: 'WITHDRAWAL_PERIOD_ACTIVE' },
      });
      const jobs = await world.admin.jobOutbox.findMany({ where: { queue: 'alert-eval' } });
      expect(jobs.map((j) => j.payload)).toEqual([
        { kind: 'SALE_BLOCKED', tenantId: owner.tenantId, batchId, saleDate: TODAY },
      ]);
    });

    it('two phones change different fields of a buyer', async () => {
      const buyer = await newBuyer();
      const edit = (name: string, value: string) =>
        op(
          owner.tenantId,
          'buyer',
          'UPDATE',
          buyer.id,
          { [name]: value },
          { baseVersion: 1, changedFields: [name] },
        );
      expect(await world.one(owner, edit('address', 'গাজীপুর'))).toMatchObject({ status: 'APPLIED' });
      expect(await world.one(accountant, edit('mobile', '+8801712345678'))).toMatchObject({
        status: 'MERGED',
      });
      expect(await read(`/buyers/${buyer.id}`)).toMatchObject({
        address: 'গাজীপুর',
        mobile: '+8801712345678',
      });
    });
  });
});
