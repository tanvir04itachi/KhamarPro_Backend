import { uuid7 } from '../../src/shared';
import { type Body, FARM, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

/** B19 weight samples and growth curve (APIEndpoint §10; FR-SMP-01..03, -05; M-72, M-73). */
describe('Growth sampling (B19) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let elsewhere: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;
  let tenant: string;

  const newBatch = async (body: Body = {}): Promise<string> => (await world.batch(owner, farmId, body)).id;
  const post = (who: Phone, batchId: string, body: Body, tenantId = tenant) =>
    world.call(who, 'post', `/batches/${batchId}/samples`, tenantId).send({
      sampleDate: TODAY,
      sampleCount: 20,
      totalWeightKg: '15',
      ...body,
    });
  const read = async (who: Phone, path: string): Promise<Body> =>
    (await world.call(who, 'get', path, tenant).expect(200)).body.data as Body;
  const kpis = (batchId: string) => read(owner, `/batches/${batchId}/kpis`);
  const curve = async (batchId: string) =>
    (await read(worker, `/batches/${batchId}/growth-curve`)) as {
      target: Body[];
      actual: Body[];
      ageDays: number;
    };
  const sample = (batchId: string, body: Body = {}, id = uuid7()) =>
    op(tenant, 'sample', 'INSERT', id, {
      batchId,
      sampleDate: TODAY,
      sampleCount: 20,
      totalWeightKg: '15',
      ...body,
    });

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    worker = await world.signUp();
    elsewhere = await world.signUp();
    accountant = await world.signUp();
    stranger = await world.signUp();
    tenant = owner.tenantId;
    farmId = (await world.create(owner, '/farms', FARM)).id;
    const otherFarm = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, elsewhere, 'WORKER', [otherFarm]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
  }, 120_000);

  afterAll(() => world?.stop());

  it('computes average, deviation and biomass, and fills the batch figures', async () => {
    const id = await newBatch({ initialAvgWeightKg: '0.042' });
    await world.create(owner, `/batches/${id}/daily-records`, {
      recordDate: '2026-12-27',
      mortality: 20,
      feed: [{ qty: '900', qtyUnit: 'KG' }],
    });
    const saved = (await post(worker, id, {}).expect(201)).body.data;
    expect(saved).toMatchObject({
      batchId: id,
      sampleDate: TODAY,
      sampleCount: 20,
      totalWeightKg: '15.000',
      individualWeightsKg: [],
      avgWeightKg: '0.750',
      avgWeightG: '750.000',
      cvPct: null,
      ageDays: 18,
      targetWeightG: '748.571',
      deviationPct: '0.19',
      population: 980,
      biomassKg: '735.000',
      recordedBy: { id: worker.userId },
    });
    expect(await kpis(id)).toMatchObject({
      latestAvgWeightKg: '0.750',
      latestSampleDate: TODAY,
      biomassKg: '735.000',
      fcr: '1.22',
      dailyGainG: '39.33',
      sgr: null,
      epef: null,
    });
    // The batch and its stored figures follow too.
    expect(await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } })).toMatchObject({
      latestSampleDate: new Date(`${TODAY}T00:00:00Z`),
    });
  });

  it('gives the uniformity of individual weights', async () => {
    const id = await newBatch();
    const weights = ['0.700', '0.750', '0.800'];
    const res = await post(worker, id, {
      sampleCount: 3,
      totalWeightKg: undefined,
      individualWeightsKg: weights,
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      totalWeightKg: '2.250',
      individualWeightsKg: weights,
      cvPct: '6.67',
    });
  });

  it('is saved once, whatever is sent again', async () => {
    const id = await newBatch();
    const sampleId = uuid7();
    const first = await post(worker, id, { id: sampleId }).expect(201);
    expect((await post(worker, id, { id: sampleId }).expect(201)).body.data).toEqual(first.body.data);
    const other = await post(worker, id, { id: sampleId, totalWeightKg: '16' }).expect(409);
    expect(other.body.error.code).toBe('DUPLICATE_CLIENT_ID');
    const both = uuid7();
    const twice = await Promise.all([post(worker, id, { id: both }), post(worker, id, { id: both })]);
    expect(twice.map((r) => r.status)).toEqual([201, 201]);
    expect(await world.admin.sample.count({ where: { batchId: id } })).toBe(2);
  });

  it('draws the curve with one point per day and uses the last weighing', async () => {
    const id = await newBatch({ initialAvgWeightKg: '0.042' });
    await post(owner, id, { sampleDate: '2026-12-24', totalWeightKg: '9.6' }).expect(201);
    await post(worker, id, { totalWeightKg: '30' }).expect(201);
    await post(worker, id, { totalWeightKg: '15' }).expect(201);
    // An older day that arrives later does not replace the newest weight.
    await post(owner, id, { sampleDate: '2026-12-17', totalWeightKg: '3.4' }).expect(201);
    const { target, actual, ageDays } = await curve(id);
    expect(ageDays).toBe(18);
    expect(target.length).toBeGreaterThan(2);
    expect(target[0]).toEqual({
      ageDays: expect.any(Number),
      weightG: expect.stringMatching(/^\d+\.\d{3}$/),
    });
    expect(actual.map((p) => [p['ageDays'], p['avgWeightG'], p['dailyGainG']])).toEqual([
      [0, '42.000', null],
      [7, '170.000', '18.29'],
      [14, '480.000', '44.29'],
      [18, '750.000', '67.50'],
    ]);
    expect(actual[2]).toMatchObject({ deviationPct: '0.00' });
    expect(await kpis(id)).toMatchObject({ latestAvgWeightKg: '0.750', latestSampleDate: TODAY });
  });

  it('lists newest first in pages and by period', async () => {
    const id = await newBatch();
    for (const day of ['2026-12-26', '2026-12-27', TODAY])
      await post(worker, id, { sampleDate: day }).expect(201);
    const page = await world.call(worker, 'get', `/batches/${id}/samples?limit=2`, tenant).expect(200);
    const dates = (rows: Body[]) => rows.map((s) => s['sampleDate']);
    expect(dates(page.body.data)).toEqual([TODAY, '2026-12-27']);
    const next = encodeURIComponent(page.body.meta.nextCursor as string);
    const rest = await world
      .call(worker, 'get', `/batches/${id}/samples?limit=2&cursor=${next}`, tenant)
      .expect(200);
    expect(dates(rest.body.data)).toEqual(['2026-12-26']);
    expect(rest.body.meta.nextCursor).toBeNull();
    const period = `/batches/${id}/samples?from=2026-12-27&to=2026-12-27`;
    expect(dates((await world.call(worker, 'get', period, tenant).expect(200)).body.data)).toEqual([
      '2026-12-27',
    ]);
    await world.call(worker, 'get', `/batches/${id}/samples?cursor=x`, tenant).expect(400);
  });

  it.each([
    [{ sampleDate: '2026-12-09' }, { field: 'sampleDate', issue: 'beforePlacement' }],
    [{ sampleDate: '2026-12-29' }, { field: 'sampleDate', issue: 'tooLate' }],
    [{ sampleCount: 1001 }, { field: 'sampleCount', issue: 'moreThanPopulation', population: 1000 }],
    [{ individualWeightsKg: ['1'] }, { field: 'individualWeightsKg', issue: 'countMismatch' }],
    [{ sampleCount: 0 }, { field: 'sampleCount' }],
    [{ totalWeightKg: '0' }, { field: 'totalWeightKg' }],
    [{ totalWeightKg: undefined }, { field: 'totalWeightKg', issue: 'required' }],
    [{ stockingLineId: uuid7() }, { field: 'stockingLineId' }],
  ])('refuses %j', async (body, detail) => {
    const res = await post(owner, await newBatch(), body).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining(detail)]));
  });

  it('leaves samples beyond the back-date window to owners and managers (BR-05)', async () => {
    const id = await newBatch();
    const old = { sampleDate: '2026-12-24' };
    const res = await post(worker, id, old).expect(422);
    expect(res.body.error).toMatchObject({
      code: 'BACKDATE_WINDOW_EXCEEDED',
      details: [{ field: 'sampleDate', issue: 'needsManager', windowDays: 3 }],
    });
    // Written on that day by a phone without a connection.
    await post(worker, id, { ...old, clientCreatedAt: '2026-12-24T10:00:00Z' }).expect(201);
    await post(owner, id, { sampleDate: '2026-12-12' }).expect(201);
  });

  it('is for who works on the farm', async () => {
    const id = await newBatch();
    await post(elsewhere, id, {}).expect(404);
    await post(accountant, id, {}).expect(403);
    await world.call(accountant, 'get', `/batches/${id}/samples`, tenant).expect(403);
    await world.call(elsewhere, 'get', `/batches/${id}/growth-curve`, tenant).expect(404);
    await world.call(stranger, 'get', `/batches/${id}/samples`, stranger.tenantId).expect(404);
    await post(stranger, id, {}, stranger.tenantId).expect(404);
  });

  it('refuses a closed batch, and a placement after the first weighing', async () => {
    const id = await newBatch();
    await post(owner, id, { sampleDate: '2026-12-20' }).expect(201);
    const { version } = await read(owner, `/batches/${id}`);
    const later = await world
      .call(owner, 'patch', `/batches/${id}`, tenant)
      .send({ version, startDate: '2026-12-21', reason: 'x' })
      .expect(400);
    expect(later.body.error.details).toMatchObject([
      { issue: 'afterFirstRecord', firstRecord: '2026-12-20' },
    ]);
    await world
      .call(owner, 'post', `/batches/${id}/close`, tenant)
      .send({ lost: 1000, reason: 'x' })
      .expect(200);
    expect((await post(owner, id, {}).expect(410)).body.error.code).toBe('BATCH_CLOSED');
    // Its curve stays readable.
    expect((await curve(id)).actual).toHaveLength(1);
  });

  describe('offline', () => {
    it('takes a weighing from a phone once and sends it to the others with the new figures', async () => {
      const id = await newBatch();
      const { nextToken } = await world.pull(owner);
      const sent = sample(id);
      expect(await world.one(worker, sent)).toMatchObject({ status: 'APPLIED', serverVersion: 1 });
      expect((await world.one(worker, sent)).status).toBe('DUPLICATE');
      for (const again of ['INSERT', 'UPSERT']) {
        const res = await world.one(worker, { ...sent, opId: uuid7(), op: again });
        expect(res).toMatchObject({ status: 'DUPLICATE', serverVersion: 1 });
      }
      expect(await world.admin.sample.count({ where: { batchId: id } })).toBe(1);

      const { changes } = await world.pull(owner, nextToken);
      const down = changes.find((c) => c.entity === 'sample');
      expect(down).toMatchObject({ id: sent['id'], op: 'UPSERT', version: 1, row: { avgWeightKg: '0.750' } });
      // What depends on later deaths is left to the device.
      expect(down?.row).not.toHaveProperty('biomassKg');
      const figures = changes.find((c) => c.entity === 'batch_kpi' && c.id === id);
      expect(figures?.row).toMatchObject({ latestAvgWeightKg: '0.750', biomassKg: '750.000' });
    });

    it('is only added, waits for its batch and follows the same rules', async () => {
      const id = await newBatch();
      const sent = sample(id);
      await world.one(worker, sent);
      const edit = op(
        tenant,
        'sample',
        'UPDATE',
        sent['id'] as string,
        { sampleCount: 5 },
        {
          baseVersion: 1,
          changedFields: ['sampleCount'],
        },
      );
      expect(await world.one(worker, edit)).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
      expect(await world.one(worker, sample(uuid7()))).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      expect(await world.one(elsewhere, sample(id))).toMatchObject({ error: { code: 'FORBIDDEN_FARM' } });
      expect(await world.one(accountant, sample(id))).toMatchObject({ error: { code: 'FORBIDDEN_ROLE' } });
      expect(await world.one(worker, sample(id, { sampleCount: 2000 }))).toMatchObject({
        error: { code: 'VALIDATION_FAILED', details: [{ issue: 'moreThanPopulation' }] },
      });
      expect((await world.pull(elsewhere)).changes.filter((c) => c.entity === 'sample')).toEqual([]);
      expect((await world.pull(accountant)).changes.filter((c) => c.entity === 'sample')).toEqual([]);
    });
  });
});
