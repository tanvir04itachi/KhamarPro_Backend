import { mkdirSync, writeFileSync } from 'node:fs';

import { uuid7 } from '../../src/shared';
import { type Body, FARM, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string; version: number };
const PREVIEW = process.env['DOCUMENT_PREVIEW_DIR'];

/** B31 printed documents (APIEndpoint §1.9, §14.4, §15.3, §16.4; FR-SAL-05, -06, FR-HLT-17; X-13). */
describe('Documents to print (B31) over HTTP', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let stranger: Phone;
  let farmId: string;
  let batchId: string;

  const get = (path: string, who = owner) =>
    world.call(who, 'get', path, who === stranger ? stranger.tenantId : owner.tenantId);
  const create = (path: string, body: Body): Promise<Saved> => world.create(owner, path, body);
  /** The text a reader sees. */
  const page = async (path: string, who = owner): Promise<string> => {
    const res = await get(path, who).expect(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    if (PREVIEW) {
      mkdirSync(PREVIEW, { recursive: true });
      writeFileSync(`${PREVIEW}/${path.replace(/[^a-z]+/gi, '-').slice(-40)}.html`, res.text);
    }
    const body = res.text.slice(res.text.indexOf('<body>')).replace(/<[^>]+>/g, ' ');
    return body.replace(/\s+/g, ' ');
  };
  const sell = (over: Body = {}) =>
    create(`/batches/${batchId}/sales`, {
      buyerId: over['buyerId'],
      saleDate: TODAY,
      productType: 'LIVE_BIRD',
      qtyUnits: 500,
      settlementWeightKg: '980',
      pricingUnit: 'PER_KG',
      unitPrice: '140',
      ...over,
    });
  const newBuyer = async (over: Body = {}) =>
    (await create('/buyers', { type: 'ARATDAR', name: 'করিম পোল্ট্রি আড়ত', ...over })).id;
  const numberOf = (id: string) => `#${id.slice(-8).toUpperCase()}`;

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager] = [await world.signUp(), await world.signUp()];
    [worker, stranger] = [await world.signUp(), await world.signUp()];
    farmId = (await create('/farms', { ...FARM, name: 'মদিনা পোল্ট্রি', contactMobile: '01712345678' })).id;
    batchId = (await world.batch(owner, farmId, { startDate: '2026-12-01' })).id;
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
  }, 120_000);

  afterAll(() => world?.stop());

  it('prints the sales memo in Bangla, with the farm, weights, deductions and what is due', async () => {
    const buyerId = await newBuyer({ mobile: '01812345678', address: 'কাওরান বাজার, <ঢাকা>' });
    const sale = await sell({
      buyerId,
      farmWeightKg: '985',
      deductions: [{ type: 'TRANSPORT', amount: '1200' }],
      vehicleNo: 'ঢাকা মেট্রো-ট ১১-২২৩৩',
      paymentReceived: { amount: '100000', method: 'CASH' },
    });
    const { code } = (await get(`/batches/${batchId}`).expect(200)).body.data as Body;
    const memo = await page(`/sales/${sale.id}/memo.html`);
    for (const text of [
      'মদিনা পোল্ট্রি',
      'শ্রীপুর, গাজীপুর',
      '০১৭১২-৩৪৫৬৭৮',
      `বিক্রয় মেমো ${numberOf(sale.id)} ২৮ ডিসে ২০২৬`,
      'ক্রেতা করিম পোল্ট্রি আড়ত মোবাইল ০১৮১২-৩৪৫৬৭৮ ঠিকানা কাওরান বাজার, &lt;ঢাকা&gt;',
      `ব্যাচ ${String(code)}`,
      'খামারের ওজন ৯৮৫.০০০ কেজি',
      '৫০০ ৯৮০.০০০ কেজি ৳ ১৪০.০০ / কেজি ৳ ১,৩৭,২০০.০০',
      'পরিবহন −৳ ১,২০০.০০ নিট টাকা ৳ ১,৩৬,০০০.০০ জমা ৳ ১,০০,০০০.০০ বাকি ৳ ৩৬,০০০.০০',
      'খামারির সই',
    ]) {
      expect(memo).toContain(text);
    }
    expect(memo).not.toContain('বাতিল');
    const english = await page(`/sales/${sale.id}/memo.html?lang=en`);
    expect(english).toContain('Sales memo');
    expect(english).toContain('Transport −৳ 1,200.00 Net amount ৳ 1,36,000.00');

    // Priced by maund: both weights.
    const byMaund = await sell({ buyerId, qtyUnits: 100, pricingUnit: 'PER_MAUND', unitPrice: '5000' });
    expect(await page(`/sales/${byMaund.id}/memo.html`)).toContain('২৬.২৬ মণ (৯৮০.০০০ কেজি)');

    await world
      .call(owner, 'post', `/sales/${byMaund.id}/cancel`, owner.tenantId)
      .send({ reason: 'ভুল' })
      .expect(200);
    const cancelled = await page(`/sales/${byMaund.id}/memo.html`);
    expect(cancelled).toContain('বাতিল');
    expect(cancelled).not.toContain('বাকি');
  });

  it('prints the receipt of money in and out', async () => {
    const buyerId = await newBuyer({ openingBalance: '500' });
    const sale = await sell({ buyerId, qtyUnits: 10, settlementWeightKg: '20' });
    const party = { farmId, partyType: 'BUYER', partyId: buyerId, direction: 'IN' };
    const payment = { ...party, amount: '4000', method: 'BKASH', reference: '8N7A6B5C', paidOn: TODAY };
    const { id } = await create('/payments', payment);
    const receipt = await page(`/payments/${id}/receipt.html`);
    expect(receipt).toContain(`টাকা প্রাপ্তির রশিদ ${numberOf(id)}`);
    expect(receipt).toContain('টাকার পরিমাণ ৳ ৪,০০০.০০ মাধ্যম বিকাশ রেফারেন্স 8N7A6B5C');
    expect(receipt).toContain(`আগের বাকি ৳ ৫০০.০০ বিক্রয় মেমো ${numberOf(sale.id)} ৳ ২,৮০০.০০ অগ্রিম ৳ ৭০০.০০`);
    const supplier = await create('/suppliers', { type: 'FEED', name: 'রহমান ট্রেডার্স' });
    const out = { farmId, partyType: 'SUPPLIER', partyId: supplier.id, direction: 'OUT' };
    const paid = await create('/payments', { ...out, amount: '700', method: 'CASH', paidOn: TODAY });
    expect(await page(`/payments/${paid.id}/receipt.html?lang=en`)).toContain('Paid to রহমান ট্রেডার্স');
    await world
      .call(owner, 'post', `/payments/${paid.id}/cancel`, owner.tenantId)
      .send({ reason: 'ভুল' })
      .expect(200);
    const cancelled = await page(`/payments/${paid.id}/receipt.html`);
    expect(cancelled).toContain('বাতিল');
    expect(cancelled).not.toContain('অগ্রিম');
  });

  it('prints the profit of a batch and the cash book', async () => {
    const batch = await world.batch(owner, (await create('/farms', FARM)).id);
    const { farmId: farm } = (await get(`/batches/${batch.id}`).expect(200)).body.data as Body;
    const spent = { farmId: farm, category: 'LABOUR', amount: '1500', expenseDate: TODAY };
    await create('/expenses', { ...spent, batchId: batch.id, paymentMethod: 'NAGAD', reference: 'V-7' });
    const profit = await page(`/batches/${batch.id}/profit.html`);
    expect(profit).toContain('বাচ্চা ৳ ৪০,০০০.০০ শ্রম ৳ ১,৫০০.০০');
    expect(profit).toContain('মোট খরচ ৳ ৪১,৫০০.০০ ক্ষতি −৳ ৪১,৫০০.০০');
    expect(await page(`/batches/${batch.id}/profit.html?mode=DIRECT&lang=en`)).toContain(
      'Without the share of common costs.',
    );
    const book = await page(`/cashbook.html?farmId=${String(farm)}&from=2026-12-01`);
    expect(book).toContain('১ ডিসে ২০২৬ – ২৮ ডিসে ২০২৬');
    expect(book).toMatch(/শ্রম — খরচ, BR-\d+-\d+, V-7 নগদ \(মোবাইল\) ১,৫০০.০০ −৪১,৫০০.০০/);
    expect(book).toContain('শেষ জের −৳ ৪১,৫০০.০০');
    expect(await page(`/cashbook.html?farmId=${String(farm)}&date=2026-12-02`)).toContain(
      'এই সময়ে কোনো লেনদেন নেই।',
    );
  });

  it('prints what the livestock office needs to know about a suspected disease (FR-HLT-17)', async () => {
    const symptom = await world.admin.symptom.findFirstOrThrow({
      where: { notifiable: true, group: 'POULTRY' },
    });
    const seen = { type: 'DISEASE', eventDate: TODAY, severity: 'SEVERE', notes: 'সকাল থেকে ঝিমাচ্ছে' };
    const log = (over: Body) => create(`/batches/${batchId}/health-events`, { ...seen, ...over });
    const event = await log({ symptomIds: [symptom.id] });
    const url = (event['notifiable'] as Body)['incidentPdfUrl'] as string;
    expect(url).toBe(`/health-events/${event.id}/incident.html`);
    const summary = await page(url, worker);
    for (const text of [
      'উপজেলা প্রাণিসম্পদ অফিস',
      symptom.nameBn,
      'তীব্রতা গুরুতর মন্তব্য সকাল থেকে ঝিমাচ্ছে',
      'শুরুর সংখ্যা ১,০০০',
      'রোগ নির্ণয় নয়',
    ]) {
      expect(summary).toContain(text);
    }
    // Nothing to report.
    const other = await log({});
    await get(`/health-events/${other.id}/incident.html`).expect(404);
    await world
      .call(owner, 'post', `/health-events/${event.id}/cancel`, owner.tenantId)
      .send({ reason: 'ভুল' })
      .expect(200);
    await get(url).expect(404);
  });

  it('is for who may see the record and its money, and makes no PDF here', async () => {
    const sale = await sell({ buyerId: await newBuyer(), qtyUnits: 10, settlementWeightKg: '20' });
    const memo = `/sales/${sale.id}/memo`;
    for (const who of [manager, worker]) {
      await get(`${memo}.html`, who).expect(403);
      await get(`/batches/${batchId}/profit.html`, who).expect(403);
      await get(`/cashbook.html?farmId=${farmId}`, who).expect(403);
    }
    await get(`${memo}.html`, stranger).expect(404);
    await get(`/batches/${batchId}/profit.html`, stranger).expect(404);
    await get(`/cashbook.html?farmId=${farmId}`, stranger).expect(404);
    await get(`/sales/${uuid7()}/memo.html`).expect(404);
    await get(`/payments/${uuid7()}/receipt.html`).expect(404);
    await get(`${memo}.docx`).expect(404);
    await get(`${memo}.html?lang=fr`).expect(400);
    for (const path of [memo, `/batches/${batchId}/profit`, '/cashbook']) {
      const res = await get(`${path}.pdf?${path === '/cashbook' ? `farmId=${farmId}` : ''}`).expect(501);
      expect(res.body).toMatchObject({ error: { code: 'PDF_RENDERER_DISABLED' } });
    }
  });
});
