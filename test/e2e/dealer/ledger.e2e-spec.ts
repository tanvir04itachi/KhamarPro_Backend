import { uuid7 } from '../../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../../helpers/sync-world';

type Saved = Body & { id: string; version: number };

/** B33: the account of a dealer and a farm (APIEndpoint §22.1, §23; FR-DLR-03, -04, -06, FR-SAL-13, BR-11). */
describe('Dealer accounts (B33)', () => {
  let world: SyncWorld;
  let dealer: Phone;
  let owner: Phone;
  let farmId: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch', path: string) =>
    world.call(who, method, path, who.tenantId);
  const read = async (who: Phone, path: string): Promise<Body> =>
    (await as(who, 'get', path).expect(200)).body.data as Body;
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details: Body[] };
    return { code, ...details[0] };
  };
  /** A dealer and a farm that share an account, with a batch of 1000 birds. */
  const newAccount = async (): Promise<{ shop: Phone; linkId: string; batchId: string }> => {
    const shop = await world.signUp('DEALER');
    const res = await as(shop, 'post', '/dealer/links')
      .send({ mobile: owner.mobile, farmerName: 'সালমা' })
      .expect(201);
    const [request] = (await read(owner, '/consent-requests')) as unknown as Saved[];
    await as(owner, 'post', `/consent-requests/${request?.id}/accept`).send({}).expect(200);
    return { shop, linkId: res.body.data.id as string, batchId: (await world.batch(owner, farmId)).id };
  };
  const record = (who: Phone, body: Body) =>
    as(who, 'post', '/dealer/ledger').send({ entryDate: '2026-12-02', ...body });
  const recorded = async (who: Phone, body: Body): Promise<Saved> =>
    (await record(who, body).expect(201)).body.data as Saved;
  const bags = (over: Body = {}): Body => ({
    itemName: 'ব্রয়লার গ্রোয়ার ফিড',
    qty: '50',
    unit: 'BAG',
    creditPrice: '3000',
    cashPrice: '2850',
    ...over,
  });
  const supply = (linkId: string, over: Body = {}): Body => ({
    linkId,
    type: 'CREDIT_SUPPLY',
    lines: [bags()],
    ...over,
  });
  const buyback = (linkId: string, over: Body = {}): Body => ({
    linkId,
    type: 'BUYBACK',
    buyback: { qtyUnits: 500, weightKg: '1000', unitPrice: '140' },
    ...over,
  });
  const ledger = (who: Phone, linkId: string, query = ''): Promise<Body> =>
    read(
      who,
      who.tenantId === owner.tenantId
        ? `/dealer-accounts/${linkId}/ledger?${query}`
        : `/dealer/ledger?linkId=${linkId}&${query}`,
    );
  /** Read by both sides, which must see the same. */
  const both = async (shop: Phone, linkId: string): Promise<Body & { lines: Saved[] }> => {
    const [theirs, ours] = [await ledger(shop, linkId), await ledger(owner, linkId)];
    expect(ours).toEqual(theirs);
    return theirs as Body & { lines: Saved[] };
  };
  const newBuyer = (): Promise<Saved> => world.create(owner, '/buyers', { type: 'DEALER', name: 'ডিলার' });
  const sell = async (linkId: string, batchId: string, over: Body = {}) =>
    as(owner, 'post', `/batches/${batchId}/sales`).send({
      buyerId: (await newBuyer()).id,
      saleDate: TODAY,
      productType: 'LIVE_BIRD',
      qtyUnits: 500,
      settlementWeightKg: '1000',
      pricingUnit: 'PER_KG',
      unitPrice: '140',
      channel: 'DEALER_BUYBACK',
      dealerLinkId: linkId,
      ...over,
    });
  const sold = async (linkId: string, batchId: string, over: Body = {}): Promise<Saved> => {
    const res = await sell(linkId, batchId, over);
    expect([res.status, res.body.error]).toEqual([201, undefined]);
    return res.body.data as Saved;
  };

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    farmId = (await world.create(owner, '/farms', FARM)).id;
    dealer = await world.signUp('DEALER');
  }, 120_000);

  afterEach(() => world.clock.set(NOW));
  afterAll(() => world?.stop());

  it('AC-16 / TV-03: both see markup 7,500 (5.26%) and a balance of 5,000', async () => {
    const { shop, linkId, batchId } = await newAccount();
    const first = await recorded(shop, supply(linkId, { batchId, amount: '150000.00', note: ' গ্রোয়ার ' }));
    expect(first).toMatchObject({
      type: 'CREDIT_SUPPLY',
      amount: '150000.00',
      balanceEffect: '150000.00',
      batchId,
      note: 'গ্রোয়ার',
      recordedBy: 'DEALER',
      lines: [
        { ...bags(), qty: '50.000', creditPrice: '3000.00', cashPrice: '2850.00', lineTotal: '150000.00' },
      ],
      balance: '150000.00',
      owedBy: 'FARMER',
      creditMarkup: '7500.00',
      creditMarkupPct: '5.26',
    });
    await recorded(shop, buyback(linkId, { batchId, entryDate: '2026-12-26' }));
    const last = await recorded(shop, { linkId, type: 'PAYMENT', amount: '5000', entryDate: '2026-12-27' });
    expect(last).toMatchObject({ balance: '5000.00', creditMarkup: '7500.00', creditMarkupPct: '5.26' });

    const account = await both(shop, linkId);
    expect(account).toMatchObject({
      status: 'ACTIVE',
      balance: '5000.00',
      owedBy: 'FARMER',
      creditMarkup: '7500.00',
      creditMarkupPct: '5.26',
      openDisputes: 0,
    });
    expect(account.lines.map((l) => [l['type'], l['balanceEffect'], l['balanceAfter']])).toEqual([
      ['PAYMENT', '-5000.00', '5000.00'],
      ['BUYBACK', '-140000.00', '10000.00'],
      ['CREDIT_SUPPLY', '150000.00', '150000.00'],
    ]);
    expect((await read(owner, '/dealer-accounts')) as unknown as Body[]).toContainEqual(
      expect.objectContaining({ linkId, balance: '5000.00', owedBy: 'FARMER' }),
    );
    expect(await read(shop, '/dealer/links')).toMatchObject([{ id: linkId, balance: '5000.00' }]);
  });

  it('takes discounts and adjustments both ways, and tells when the dealer owes', async () => {
    const { shop, linkId } = await newAccount();
    await recorded(
      shop,
      supply(linkId, { lines: [bags({ qty: '1', creditPrice: '100', cashPrice: null })] }),
    );
    expect(await recorded(shop, { linkId, type: 'DISCOUNT', amount: '10' })).toMatchObject({
      balance: '90.00',
    });
    const adjust = (amount: string) =>
      recorded(shop, { linkId, type: 'ADJUSTMENT', amount, note: 'পুরোনো হিসাব' });
    expect(await adjust('15')).toMatchObject({ balance: '105.00', amount: '15.00' });
    expect(await adjust('-200')).toMatchObject({
      balance: '-95.00',
      owedBy: 'DEALER',
      creditMarkup: '0.00',
      creditMarkupPct: null,
    });
    await both(shop, linkId);
  });

  it('shows a period page by page, with the balance before it', async () => {
    const { shop, linkId } = await newAccount();
    for (const day of ['01', '02', '03', '04', '05']) {
      await recorded(shop, {
        linkId,
        type: 'ADJUSTMENT',
        amount: day,
        note: 'x',
        entryDate: `2026-12-${day}`,
      });
    }
    const page = async (query: string) =>
      (
        await as(shop, 'get', `/dealer/ledger?linkId=${linkId}&from=2026-12-02&to=2026-12-04${query}`).expect(
          200,
        )
      ).body as { data: Body & { lines: Saved[] }; meta: { nextCursor: string | null } };
    const first = await page('&limit=2');
    expect(first.data).toMatchObject({ openingBalance: '1.00', balance: '15.00' });
    const second = await page(`&limit=2&cursor=${String(first.meta.nextCursor)}`);
    expect([...first.data.lines, ...second.data.lines].map((l) => l['balanceAfter'])).toEqual([
      '10.00',
      '6.00',
      '3.00',
    ]);
    expect(second.meta.nextCursor).toBeNull();
    await as(shop, 'get', `/dealer/ledger?linkId=${linkId}&cursor=abc`).expect(400);
  });

  it('saves a line once', async () => {
    const { shop, linkId } = await newAccount();
    const body = supply(linkId, { id: uuid7() });
    const first = await recorded(shop, body);
    expect(await recorded(shop, body)).toEqual(first);
    const other = await record(shop, { ...body, lines: [bags({ qty: '51' })] }).expect(409);
    expect(errorOf(other).code).toBe('DUPLICATE_CLIENT_ID');
    const results = await Promise.all([1, 2, 3].map(() => record(shop, supply(linkId, { id: body['id'] }))));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect((await both(shop, linkId)).lines).toHaveLength(1);
  });

  it.each<[Body, string, string]>([
    [{ lines: undefined }, 'lines', 'required'],
    [{ amount: '149999' }, 'amount', 'doesNotAddUp'],
    [{ lines: [{ itemName: 'x', qty: '1', unit: 'BAG', creditPrice: '0' }] }, 'amount', 'notAboveZero'],
    [{ entryDate: '2026-12-29' }, 'entryDate', 'inFuture'],
    [{ repayment: 'BY_DATE' }, 'dueDate', 'required'],
    [{ dueDate: '2027-01-15' }, 'dueDate', 'onlyByDate'],
    [{ repayment: 'BY_DATE', dueDate: '2026-12-01' }, 'dueDate', 'beforeEntry'],
    [{ batchId: '0193d000-0001-7000-8000-0000000000ff' }, 'batchId', 'notFound'],
    [{ buyback: { weightKg: '1', unitPrice: '1' } }, 'buyback', 'otherType'],
    [{ type: 'REVERSAL' }, 'type', 'isIn'],
    [{ type: 'PAYMENT', lines: undefined }, 'amount', 'required'],
    [{ type: 'PAYMENT', amount: '5' }, 'lines', 'otherType'],
    [{ type: 'PAYMENT', amount: '-5', lines: undefined }, 'amount', 'notAboveZero'],
    [{ type: 'ADJUSTMENT', amount: '5', lines: undefined }, 'note', 'required'],
    [{ type: 'ADJUSTMENT', amount: '0', lines: undefined, note: 'x' }, 'amount', 'notZero'],
    [{ type: 'BUYBACK', lines: undefined }, 'buyback', 'required'],
    [{ replacesEntryId: '0193d000-0001-7000-8000-0000000000ff' }, 'replacesEntryId', 'otherType'],
  ])('refuses %j', async (over, field, issue) => {
    shared ??= await newAccount();
    const res = await record(shared.shop, supply(shared.linkId, over)).expect(400);
    expect(errorOf(res)).toMatchObject({ code: 'VALIDATION_FAILED', field, issue });
  });
  let shared: { shop: Phone; linkId: string } | undefined;

  it('needs the yes of the farm first, and settles only after it stops (AC-17)', async () => {
    const { linkId, shop } = await newAccount();
    await recorded(shop, supply(linkId));
    const consents = (await read(owner, '/consents')) as unknown as (Saved & Body)[];
    const consent = consents.find((c) => c['granteeTenantId'] === shop.tenantId);
    await as(owner, 'post', `/consents/${consent?.id}/revoke`).expect(200);
    for (const body of [supply(linkId), { linkId, type: 'ADJUSTMENT', amount: '1', note: 'x' }]) {
      expect(errorOf(await record(shop, body).expect(410))).toMatchObject({
        code: 'CONSENT_REVOKED',
        issue: 'onlySettle',
      });
    }
    expect(await recorded(shop, { linkId, type: 'PAYMENT', amount: '150000' })).toMatchObject({
      balance: '0.00',
    });
    expect(await both(shop, linkId)).toMatchObject({ status: 'REVOKED', balance: '0.00' });

    const stranger = await world.signUp();
    const res = await as(dealer, 'post', '/dealer/links')
      .send({ mobile: stranger.mobile, farmerName: 'নতুন' })
      .expect(201);
    const early = await record(dealer, supply(res.body.data.id as string)).expect(403);
    expect(errorOf(early).code).toBe('CONSENT_REQUIRED');
  });

  it('takes a wrong line back with an opposite one, once (BR-11)', async () => {
    const { shop, linkId } = await newAccount();
    const wrong = await recorded(shop, supply(linkId));
    const reverse = (id: string, who = shop) =>
      as(who, 'post', `/dealer/ledger/${id}/reverse`).send({ reason: 'দুইবার লেখা' });
    const back = (await reverse(wrong.id).expect(200)).body.data as Saved;
    expect(back).toMatchObject({
      type: 'REVERSAL',
      amount: '150000.00',
      balanceEffect: '-150000.00',
      entryDate: TODAY,
      note: 'দুইবার লেখা',
      reversalOfId: wrong.id,
      balance: '0.00',
      creditMarkup: '0.00',
      creditMarkupPct: null,
    });
    expect((await reverse(wrong.id).expect(200)).body.data).toEqual(back);
    expect(errorOf(await reverse(back.id).expect(409)).code).toBe('LEDGER_ENTRY_IMMUTABLE');
    await reverse(wrong.id, owner).expect(403);
    await reverse(wrong.id, dealer).expect(404);
    expect((await both(shop, linkId)).lines).toMatchObject([
      { id: back.id },
      { id: wrong.id, reversedById: back.id, version: 2 },
    ]);
  });

  describe('a dispute (FR-DLR-06)', () => {
    const dispute = (id: string, note = 'ওজন কম ছিল', who = owner) =>
      as(who, 'post', `/dealer-ledger-entries/${id}/dispute`).send({ note });
    const resolve = (who: Phone, id: string, resolution: string, note = 'আবার মাপা হয়েছে') =>
      as(who, 'post', `/dealer/ledger/${id}/dispute-resolution`).send({ resolution, note });

    it('is raised by the farm, seen by both, and answered by the dealer', async () => {
      const { shop, linkId } = await newAccount();
      const line = await recorded(shop, supply(linkId));
      const raised = (await dispute(line.id).expect(200)).body.data;
      expect(raised).toMatchObject({
        disputeStatus: 'OPEN',
        openDisputes: 1,
        balance: '150000.00',
        disputes: [{ note: 'ওজন কম ছিল', resolution: null, resolvedAt: null }],
      });
      expect((await dispute(line.id).expect(200)).body.data).toEqual(raised);
      expect(errorOf(await dispute(line.id, 'অন্য কথা').expect(400))).toMatchObject({ issue: 'alreadyOpen' });
      expect(await both(shop, linkId)).toMatchObject({ openDisputes: 1, lines: [{ disputeStatus: 'OPEN' }] });
      await resolve(owner, line.id, 'KEPT').expect(403);

      const kept = (await resolve(shop, line.id, 'KEPT').expect(200)).body.data;
      expect(kept).toMatchObject({
        disputeStatus: 'RESOLVED',
        openDisputes: 0,
        balance: '150000.00',
        disputes: [{ resolution: 'KEPT', resolutionNote: 'আবার মাপা হয়েছে' }],
      });
      expect((await resolve(shop, line.id, 'KEPT').expect(200)).body.data).toEqual(kept);
      expect(errorOf(await resolve(shop, line.id, 'CORRECTED').expect(400))).toMatchObject({
        issue: 'noOpenDispute',
      });
      // The farm can come back to it.
      world.clock.set('2026-12-27T19:00:01Z');
      await dispute(line.id, 'তবু মানি না').expect(200);
      await as(shop, 'post', `/dealer/ledger/${line.id}/reverse`).send({ reason: 'ভুল ছিল' }).expect(200);
      const [, old] = (await both(shop, linkId)).lines;
      expect(old).toMatchObject({
        disputeStatus: 'RESOLVED',
        disputes: [{ resolution: 'CORRECTED', resolutionNote: 'ভুল ছিল' }, { resolution: 'KEPT' }],
      });
      expect(errorOf(await dispute(line.id, 'আবার').expect(400))).toMatchObject({ issue: 'reversed' });
      await dispute(line.id, 'x', shop).expect(403);
      await dispute(uuid7()).expect(404);
    });

    it('is for the owner; an accountant reads the account, a worker does not', async () => {
      const { shop, linkId } = await newAccount();
      const line = await recorded(shop, supply(linkId));
      const roles = [
        ['ACCOUNTANT', 200, 200],
        ['MANAGER', 200, 403],
        ['WORKER', 403, 403],
      ] as const;
      for (const [role, list, account] of roles) {
        const member = await world.signUp();
        await world.join(owner, member, role, role === 'ACCOUNTANT' ? [] : [farmId]);
        const call = (method: 'get' | 'post', path: string) =>
          world.call(member, method, path, owner.tenantId);
        const accounts = await call('get', '/dealer-accounts').expect(list);
        if (role === 'MANAGER') expect(accounts.body.data[0]).toMatchObject({ balance: null, owedBy: null });
        await call('get', `/dealer-accounts/${linkId}/ledger`).expect(account);
        await call('post', `/dealer-ledger-entries/${line.id}/dispute`).send({ note: 'x' }).expect(403);
      }
      await as(dealer, 'get', `/dealer-accounts/${linkId}/ledger`).expect(404);
    });
  });

  describe('a buy-back (FR-SAL-13) counts once', () => {
    it('when the farm writes the sale: no money moves, the credit goes down', async () => {
      const { shop, linkId, batchId } = await newAccount();
      await recorded(shop, supply(linkId));
      const sale = await sold(linkId, batchId, { deductions: [{ type: 'TRANSPORT', amount: '500' }] });
      expect(sale).toMatchObject({
        channel: 'DEALER_BUYBACK',
        dealerLinkId: linkId,
        netAmount: '139500.00',
        paid: '139500.00',
        due: '0.00',
        populationAfter: 500,
      });
      const account = await both(shop, linkId);
      expect(account).toMatchObject({ balance: '10500.00' });
      expect(account.lines[0]).toMatchObject({
        id: sale['dealerEntryId'],
        type: 'BUYBACK',
        recordedBy: 'FARMER',
        batchId,
        buyback: { qtyUnits: 500, weightKg: '1000.000', grossAmount: '140000.00', farmWeightKg: null },
      });
      // The payment belongs to the sale.
      const [payment] = (await read(
        owner,
        `/payments?buyerId=${String(sale['buyerId'])}`,
      )) as unknown as Saved[];
      expect(payment).toMatchObject({ method: 'DEALER_OFFSET', amount: '139500.00' });
      const direct = await as(owner, 'post', `/payments/${payment?.id}/cancel`)
        .send({ reason: 'x' })
        .expect(400);
      expect(errorOf(direct)).toMatchObject({ issue: 'cancelTheSale' });

      const cancel = () => as(owner, 'post', `/sales/${sale.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      await cancel();
      await cancel();
      const after = await both(shop, linkId);
      expect(after).toMatchObject({ balance: '150000.00' });
      expect(after.lines).toHaveLength(3);
      expect(after.lines[0]).toMatchObject({ type: 'REVERSAL', recordedBy: 'FARMER', note: 'ভুল' });
    });

    it('when the dealer then writes the same animals: the line of the dealer takes its place', async () => {
      const { shop, linkId, batchId } = await newAccount();
      const sale = await sold(linkId, batchId, { settlementWeightKg: '1005' });
      const own = buyback(linkId, { batchId, entryDate: TODAY });
      const asked = errorOf(await record(shop, own).expect(400));
      expect(asked).toMatchObject({
        field: 'replacesEntryId',
        issue: 'buybackRecorded',
        entries: [{ id: sale['dealerEntryId'], weightKg: '1005.000', qtyUnits: 500 }],
      });
      const id = uuid7();
      const line = await recorded(shop, { ...own, id, replacesEntryId: sale['dealerEntryId'] });
      expect(line).toMatchObject({
        id,
        replacesEntryId: sale['dealerEntryId'],
        balance: '-140000.00',
        buyback: { weightKg: '1000.000', farmWeightKg: '1005.000' },
      });
      expect(await recorded(shop, { ...own, id, replacesEntryId: sale['dealerEntryId'] })).toEqual(line);
      const account = await both(shop, linkId);
      expect(account.lines.map((l) => l['type'])).toEqual(['BUYBACK', 'REVERSAL', 'BUYBACK']);
      // Other animals of the same day are not asked about again.
      await recorded(shop, { ...own, buyback: { weightKg: '10', unitPrice: '140' } });
      // Cancelling the sale leaves the line of the dealer.
      await as(owner, 'post', `/sales/${sale.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      expect(await both(shop, linkId)).toMatchObject({ balance: '-141400.00' });
    });

    it('when the dealer wrote it first: the farm puts its sale behind that line', async () => {
      const { shop, linkId, batchId } = await newAccount();
      const line = await recorded(shop, buyback(linkId, { entryDate: TODAY }));
      const asked = errorOf(await sell(linkId, batchId));
      expect(asked).toMatchObject({
        field: 'dealerEntryId',
        issue: 'buybackRecorded',
        entries: [{ id: line.id, weightKg: '1000.000' }],
      });
      expect(JSON.stringify(asked)).not.toContain('140');
      const other = await sell(linkId, batchId, { dealerEntryId: line.id, unitPrice: '141' });
      expect(errorOf(other)).toMatchObject({ issue: 'otherAmount' });
      expect(errorOf(await sell(linkId, batchId, { dealerEntryId: uuid7() }))).toMatchObject({
        issue: 'notFound',
      });
      const sale = await sold(linkId, batchId, { dealerEntryId: line.id });
      expect(sale).toMatchObject({ dealerEntryId: line.id, paid: '140000.00' });
      expect(await both(shop, linkId)).toMatchObject({ balance: '-140000.00', lines: [{ id: line.id }] });
      const again = await sell(linkId, batchId, { dealerEntryId: line.id, qtyUnits: 100 });
      expect(errorOf(again)).toMatchObject({ issue: 'hasSale' });
      // Another sale of the same day is no longer asked about.
      await sold(linkId, batchId, { qtyUnits: 100, settlementWeightKg: '200' });
      await as(owner, 'post', `/sales/${sale.id}/cancel`).send({ reason: 'ভুল' }).expect(200);
      expect(await both(shop, linkId)).toMatchObject({ balance: '-168000.00' });
    });

    it('when both mean other animals', async () => {
      const { shop, linkId, batchId } = await newAccount();
      await recorded(shop, buyback(linkId, { batchId, entryDate: TODAY }));
      await sold(linkId, batchId, { dealerEntryId: null });
      await recorded(shop, buyback(linkId, { batchId, entryDate: TODAY, replacesEntryId: null }));
      expect(await both(shop, linkId)).toMatchObject({ balance: '-420000.00' });
    });

    it('only with a dealer of the farm, without money, and for more than nothing', async () => {
      const { linkId, batchId } = await newAccount();
      const fails = async (over: Body, expected: Body): Promise<void> =>
        expect(errorOf(await sell(linkId, batchId, over))).toMatchObject(expected);
      await fails({ dealerLinkId: uuid7() }, { field: 'dealerLinkId', issue: 'notFound' });
      await fails({ dealerLinkId: null }, { field: 'dealerLinkId', issue: 'required' });
      await fails({ channel: 'DIRECT' }, { field: 'dealerLinkId', issue: 'otherChannel' });
      await fails(
        { paymentReceived: { amount: '1', method: 'CASH' } },
        { field: 'paymentReceived', issue: 'takesOffCredit' },
      );
      await fails({ deductions: [{ type: 'OTHER', amount: '140000' }] }, { issue: 'nothingLeft' });
    });
  });

  it('places a batch on the credit of an active dealer (FR-BAT-14)', async () => {
    const { linkId, shop } = await newAccount();
    const { id } = await world.batch(owner, farmId, { fundingType: 'DEALER_CREDIT', dealerLinkId: linkId });
    expect(await read(owner, `/batches/${id}`)).toMatchObject({
      fundingType: 'DEALER_CREDIT',
      dealerLinkId: linkId,
    });
    const consents = (await read(owner, '/consents')) as unknown as Body[];
    const consent = consents.find((c) => c['granteeTenantId'] === shop.tenantId);
    await as(owner, 'post', `/consents/${String(consent?.['id'])}/revoke`).expect(200);
    await expect(
      world.batch(owner, farmId, { fundingType: 'DEALER_CREDIT', dealerLinkId: linkId }),
    ).rejects.toThrow(/400/);
  });

  describe('on the phones', () => {
    const rows = async (who: Phone, entity: string, since?: string) => {
      const page = await world.pull(who, since);
      return { token: page.nextToken, rows: page.changes.filter((c) => c.entity === entity) };
    };

    it('brings a line written offline to both sides, and the dispute back', async () => {
      const { shop, linkId } = await newAccount();
      const [farm, desk] = [await rows(owner, 'dealer_link'), await rows(shop, 'dealer_link')];
      expect(farm.rows.find((r) => r.id === linkId)?.row).toEqual({
        id: linkId,
        dealerName: expect.any(String),
        district: null,
        upazila: null,
        status: 'ACTIVE',
        linkedAt: expect.any(String),
        version: expect.any(Number),
      });
      expect(desk.rows.map((r) => r.row)).toMatchObject([
        { id: linkId, mobile: owner.mobile, status: 'ACTIVE' },
      ]);

      const id = uuid7();
      const { linkId: _own, ...payload } = supply(linkId, { entryDate: TODAY });
      const create = op(shop.tenantId, 'dealer_ledger_entry', 'UPSERT', id, { ...payload, linkId });
      const saved = await world.one(shop, create);
      expect(saved.error).toBeUndefined();
      expect(saved).toMatchObject({ status: 'APPLIED', serverRow: { id, amount: '150000.00' } });
      expect(await world.one(shop, create)).toMatchObject({ status: 'DUPLICATE' });
      const got = await rows(owner, 'dealer_ledger_entry', farm.token);
      expect(got.rows).toMatchObject([
        { id, row: { id, balanceEffect: '150000.00', disputeStatus: 'NONE' } },
      ]);

      const action = (payload2: Body) =>
        world.one(owner, op(owner.tenantId, 'dealer_ledger_entry', 'ACTION', id, payload2));
      expect(await action({ action: 'DISPUTE', note: 'পাইনি' })).toMatchObject({ status: 'APPLIED' });
      expect(await action({ action: 'DELETE' })).toMatchObject({ status: 'REJECTED' });
      const back = await rows(shop, 'dealer_ledger_entry', desk.token);
      expect(back.rows).toMatchObject([
        { id, row: { disputeStatus: 'OPEN', disputes: [{ note: 'পাইনি' }] } },
      ]);
    });

    it('takes no lines of a farm and no edits', async () => {
      const { shop, linkId } = await newAccount();
      const line = await recorded(shop, supply(linkId));
      const create = op(owner.tenantId, 'dealer_ledger_entry', 'UPSERT', uuid7(), supply(linkId));
      expect(await world.one(owner, create)).toMatchObject({ status: 'REJECTED' });
      const edit = {
        ...op(shop.tenantId, 'dealer_ledger_entry', 'UPSERT', line.id, { note: 'x' }),
        baseVersion: 1,
      };
      expect(await world.one(shop, edit)).toMatchObject({ status: 'REJECTED' });
    });
  });
});
