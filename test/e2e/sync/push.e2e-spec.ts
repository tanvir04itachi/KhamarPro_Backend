import { uuid7 } from '../../../src/shared';
import {
  type Body,
  BROILER,
  CAUSE,
  FARM,
  NOW,
  op,
  type Phone,
  SyncWorld,
  TODAY,
} from '../../helpers/sync-world';

/** B18 push (SyncProtocol §4, §6; FR-SYN-01..05, AC-03, AC-04; scenarios S1–S3, S6–S8). */
describe('Sync push (B18) over HTTP', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let second: Phone;
  let evening: Phone;
  let accountant: Phone;
  let farmId: string;
  let tenant: string;

  const day = (batchId: string, body: Body = {}): Body => ({ batchId, recordDate: TODAY, ...body });
  const record = (batchId: string, body: Body = {}) =>
    op(tenant, 'daily_record', 'UPSERT', uuid7(), day(batchId, body));
  const newBatch = async (body: Body = {}): Promise<string> => (await world.batch(owner, farmId, body)).id;
  const population = async (batchId: string): Promise<number> =>
    (await world.call(owner, 'get', `/batches/${batchId}/kpis`, tenant).expect(200)).body.data
      .population as number;

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    worker = await world.signUp();
    second = await world.signUp();
    evening = await world.signUp();
    accountant = await world.signUp();
    tenant = owner.tenantId;
    farmId = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, second, 'WORKER', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
  }, 120_000);

  afterAll(() => world?.stop());

  describe('idempotency', () => {
    it('S1: a push cut off after 12 of 20 records and sent again stores 20 (AC-03)', async () => {
      const id = await newBatch();
      const ops = Array.from({ length: 20 }, () => record(id, { mortality: 1 }));
      const first = await world.push(worker, ops.slice(0, 12));
      expect(first.map((r) => r.status)).toEqual(Array(12).fill('APPLIED'));
      const again = await world.push(worker, ops);
      expect(again.map((r) => r.opId)).toEqual(ops.map((o) => o.opId));
      expect(again.map((r) => r.status)).toEqual([
        ...Array<string>(12).fill('DUPLICATE'),
        ...Array<string>(8).fill('APPLIED'),
      ]);
      expect(await world.admin.dailyRecordEntry.count({ where: { batchId: id } })).toBe(20);
      expect(await population(id)).toBe(980);
    });

    it('S7: applies an op sent twice at the same time once', async () => {
      const id = await newBatch();
      const sent = record(id, { mortality: 4 });
      const results = await Promise.all([1, 2, 3, 4].map(() => world.one(worker, sent)));
      expect(results.map((r) => r.status).sort()).toEqual(['APPLIED', 'DUPLICATE', 'DUPLICATE', 'DUPLICATE']);
      expect(results.map((r) => r.serverVersion)).toEqual([1, 1, 1, 1]);
      expect(await population(id)).toBe(996);
      // The same record under a new op id is known as well.
      expect(await world.one(worker, { ...sent, opId: uuid7(), op: 'INSERT' })).toMatchObject({
        status: 'DUPLICATE',
      });
      expect(await world.admin.syncOpLog.count({ where: { recordId: sent['id'] as string } })).toBe(2);
    });

    it('refuses an op id that already stands for something else', async () => {
      const id = await newBatch();
      const sent = record(id);
      await world.one(worker, sent);
      const taken = {
        status: 'REJECTED',
        error: { code: 'VALIDATION_FAILED', details: [{ issue: 'taken' }] },
      };
      expect(await world.one(worker, { ...record(id), opId: sent.opId })).toMatchObject(taken);
      expect(await world.one(second, sent)).toMatchObject(taken);
      const stranger = await world.signUp();
      const foreign = { ...op(stranger.tenantId, 'farm', 'INSERT', uuid7(), FARM), opId: sent.opId };
      expect(await world.one(stranger, foreign)).toMatchObject(taken);
      expect(await world.admin.farm.count({ where: { tenantId: stranger.tenantId } })).toBe(0);
    });
  });

  describe('daily records of several devices (FR-SYN-05)', () => {
    it('S2: adds up the deaths of two phones and flags the day (AC-04)', async () => {
      const id = await newBatch();
      expect(await world.one(worker, record(id, { mortality: 3, tempC: '33' }))).toMatchObject({
        status: 'APPLIED',
        warnings: [],
      });
      const merged = await world.one(second, record(id, { mortality: 2, tempC: '34' }));
      expect(merged).toMatchObject({
        status: 'MERGED',
        warnings: [{ code: 'CONFLICT_FLAGGED' }],
        serverRow: { mortality: 2, populationAfter: 995, conflictFlag: true },
      });
      const stored = await world.admin.dailyRecord.findFirstOrThrow({ where: { batchId: id } });
      expect(stored).toMatchObject({ mortality: 5, conflictFlag: true, entryCount: 2 });
    });

    it('S3: refuses deaths beyond the living, and goes on with the next op', async () => {
      const id = await newBatch({ initialQty: 10 });
      await world.one(worker, record(id, { mortality: 6 }));
      const results = await world.push(second, [record(id, { mortality: 5 }), record(id, { mortality: 4 })]);
      expect(results).toMatchObject([
        { status: 'REJECTED', error: { code: 'POPULATION_EXCEEDED' } },
        { status: 'MERGED' },
      ]);
      expect(results[0]?.error).toHaveProperty('message');
      expect(await population(id)).toBe(0);
    });

    it('takes a rejected op again once the reason is gone', async () => {
      const id = await newBatch({ initialQty: 10 });
      const blocker = record(id, { mortality: 8 });
      await world.one(worker, blocker);
      const late = record(id, { mortality: 5 });
      expect((await world.one(worker, late)).status).toBe('REJECTED');
      const change = { baseVersion: 1, changedFields: ['mortality'] };
      await world.one(
        worker,
        op(tenant, 'daily_record', 'UPDATE', blocker['id'] as string, { mortality: 1 }, change),
      );
      expect((await world.one(worker, late)).status).toBe('APPLIED');
    });

    it('S6: refuses a record of a batch closed on the web', async () => {
      const id = await newBatch({ initialQty: 5 });
      await world
        .call(owner, 'post', `/batches/${id}/close`, tenant)
        .send({ culls: 5, reason: 'বিক্রি শেষ' })
        .expect(200);
      expect(await world.one(worker, record(id, { mortality: 1 }))).toMatchObject({
        status: 'REJECTED',
        error: { code: 'BATCH_CLOSED' },
      });
    });

    it('adds a cause with a photo that is not uploaded yet', async () => {
      const id = await newBatch();
      const entry = record(id, { mortality: 3 });
      const payload = { entryId: entry['id'], causeId: CAUSE, count: 2, photoMediaIds: [uuid7()] };
      const detail = op(tenant, 'mortality_detail', 'INSERT', uuid7(), payload);
      expect((await world.push(worker, [entry, detail])).map((r) => r.status)).toEqual([
        'APPLIED',
        'APPLIED',
      ]);
      expect((await world.one(worker, { ...detail, opId: uuid7() })).status).toBe('APPLIED');
      expect(await world.admin.mortalityDetail.count({ where: { batchId: id } })).toBe(1);
      expect(await world.one(worker, { ...detail, opId: uuid7(), op: 'DELETE' })).toMatchObject({
        error: { code: 'VALIDATION_FAILED', details: [{ field: 'op', issue: 'notSupported' }] },
      });
    });

    it('marks a late entry as waiting for approval', async () => {
      const id = await newBatch();
      const old = record(id, { recordDate: '2026-12-20', lateReason: 'ছুটিতে ছিলাম' });
      expect(await world.one(worker, old)).toMatchObject({
        status: 'APPLIED',
        warnings: [{ code: 'LATE_ENTRY' }],
      });
    });
  });

  describe('edits field by field (SyncProtocol §6.1)', () => {
    const newFarm = async (): Promise<string> => (await world.create(owner, '/farms', FARM)).id;
    const edit = (id: string, payload: Body, baseVersion: number | null = 1) =>
      op(tenant, 'farm', 'UPDATE', id, payload, { baseVersion, changedFields: Object.keys(payload) });
    const onWeb = (id: string, version: number, body: Body) =>
      world
        .call(manager, 'patch', `/farms/${id}`, tenant)
        .send({ version, ...body })
        .expect(200);
    const conflictsOf = (recordId: string) =>
      world.admin.conflictLog.findMany({ where: { recordId }, orderBy: { field: 'asc' } });
    let manager: Phone;

    beforeAll(async () => {
      manager = await world.signUp();
      await world.join(owner, manager, 'MANAGER', [farmId]);
      // Managers see assigned farms only; the web edits here come from a second session of an owner.
      await world.admin.membership.updateMany({
        where: { userId: manager.userId, tenantId: tenant },
        data: { role: 'OWNER' },
      });
    });

    it('applies only the changed fields of a record nobody else touched', async () => {
      const id = await newFarm();
      const sent = op(
        tenant,
        'farm',
        'UPDATE',
        id,
        { name: 'নতুন নাম', district: 'খুলনা' },
        { baseVersion: 1, changedFields: ['name'] },
      );
      const result = await world.one(owner, sent);
      expect(result).toMatchObject({ status: 'APPLIED', serverVersion: 2 });
      expect(result).not.toHaveProperty('serverRow');
      expect(await world.admin.farm.findUniqueOrThrow({ where: { id } })).toMatchObject({
        name: 'নতুন নাম',
        district: FARM['district'],
      });
    });

    it('merges edits of different fields without a conflict', async () => {
      const id = await newFarm();
      await onWeb(id, 1, { district: 'খুলনা' });
      expect(await world.one(owner, edit(id, { name: 'ফোনের নাম' }))).toMatchObject({
        status: 'MERGED',
        serverVersion: 3,
        warnings: [],
        serverRow: { name: 'ফোনের নাম', district: 'খুলনা' },
      });
      expect(await conflictsOf(id)).toEqual([]);
    });

    it('lets the last write win on the same field and keeps the value it replaced', async () => {
      const id = await newFarm();
      await onWeb(id, 1, { name: 'ওয়েবের নাম', geo: { lat: '24.1', lng: '90.1' } });
      const result = await world.one(owner, edit(id, { name: 'ফোনের নাম', geo: null, address: 'ক' }));
      expect(result).toMatchObject({
        status: 'CONFLICT_FLAGGED',
        warnings: [{ code: 'CONFLICT_FLAGGED' }],
        serverRow: { name: 'ফোনের নাম', geo: null },
      });
      expect(await conflictsOf(id)).toMatchObject([
        { field: 'geo', prevValue: { lat: '24.100000', lng: '90.100000' }, newValue: null },
        {
          field: 'name',
          prevValue: 'ওয়েবের নাম',
          newValue: 'ফোনের নাম',
          deviceId: owner.deviceId,
          resolvedBy: null,
        },
      ]);
    });

    it('sees no conflict in the same value, or in two edits of one outbox', async () => {
      const id = await newFarm();
      await onWeb(id, 1, { name: 'একই নাম' });
      expect(await world.one(owner, edit(id, { name: 'একই নাম' }))).toMatchObject({ status: 'MERGED' });

      const mine = uuid7();
      const results = await world.push(owner, [
        op(tenant, 'farm', 'INSERT', mine, FARM),
        edit(mine, { name: 'প্রথম' }, null),
        edit(mine, { name: 'দ্বিতীয়' }, null),
      ]);
      expect(results).toMatchObject([
        { status: 'APPLIED', serverVersion: 1 },
        { status: 'APPLIED', serverVersion: 2 },
        { status: 'APPLIED', serverVersion: 3 },
      ]);
      expect([...(await conflictsOf(id)), ...(await conflictsOf(mine))]).toEqual([]);
    });

    it('does not take a version it left unchanged for its own', async () => {
      const id = await newFarm();
      await onWeb(id, 1, { name: 'ওয়েব' });
      // Same value as on the server: the op changes nothing.
      await world.one(owner, edit(id, { name: 'ওয়েব' }));
      expect(await world.one(owner, edit(id, { name: 'ফোন' }))).toMatchObject({ status: 'CONFLICT_FLAGGED' });
    });

    it('applies parallel edits of two devices one after the other', async () => {
      const id = await newFarm();
      const [a, b] = await Promise.all([
        world.one(owner, edit(id, { name: 'ক' })),
        world.one(manager, edit(id, { name: 'খ' })),
      ]);
      expect([a.status, b.status].sort()).toEqual(['APPLIED', 'CONFLICT_FLAGGED']);
      expect(await conflictsOf(id)).toHaveLength(1);
    });

    it('edits a daily record, with a reason for a past day', async () => {
      const id = await newBatch();
      const past = record(id, { recordDate: '2026-12-26', mortality: 5 });
      await world.one(worker, past);
      const change = (payload: Body, fields: string[]) =>
        op(tenant, 'daily_record', 'UPDATE', past['id'] as string, payload, {
          baseVersion: 1,
          changedFields: fields,
        });
      expect(await world.one(worker, change({ mortality: 2 }, ['mortality']))).toMatchObject({
        error: { code: 'FORBIDDEN_ROLE' },
      });
      expect(await world.one(owner, change({ mortality: 2 }, ['mortality']))).toMatchObject({
        error: { code: 'VALIDATION_FAILED', details: [{ field: 'reason', issue: 'required' }] },
      });
      expect(await world.one(owner, change({ mortality: 2, reason: 'ভুল' }, ['mortality']))).toMatchObject({
        status: 'APPLIED',
        serverVersion: 2,
      });
      expect(await population(id)).toBe(998);
    });

    describe('a correction made offline that arrives after midnight', () => {
      // It is 01:00 on the 28th; 22:00 on the 27th was still the day of the entry.
      const EVENING = '2026-12-27T16:00:00Z';
      const yesterday = async (): Promise<{ batchId: string; id: string }> => {
        const batchId = await newBatch();
        const entry = record(batchId, { recordDate: '2026-12-27', mortality: 5 });
        expect((await world.one(worker, entry)).status).toBe('APPLIED');
        return { batchId, id: entry['id'] as string };
      };
      const correct = (id: string, payload: Body) =>
        op(tenant, 'daily_record', 'UPDATE', id, payload, { baseVersion: 1, changedFields: ['mortality'] });

      it('is accepted by the day it was made, without a reason', async () => {
        const { batchId, id } = await yesterday();
        const result = await world.one(worker, correct(id, { mortality: 2, clientEditedAt: EVENING }));
        expect(result).toMatchObject({ status: 'APPLIED', serverVersion: 2 });
        expect(await population(batchId)).toBe(998);
        expect(await world.admin.dailyRecordRevision.count({ where: { entryId: id } })).toBe(1);
      });

      it.each([
        ['without the time', undefined],
        ['made after midnight', '2026-12-27T18:30:00Z'],
        ['from the future', '2026-12-29T16:00:00Z'],
        ['older than 14 days', '2026-12-10T16:00:00Z'],
      ])('is still refused %s', async (_name, clientEditedAt) => {
        const { batchId, id } = await yesterday();
        expect(await world.one(worker, correct(id, { mortality: 2, clientEditedAt }))).toMatchObject({
          status: 'REJECTED',
          error: { code: 'FORBIDDEN_ROLE', details: [{ field: 'id', issue: 'pastDay' }] },
        });
        expect(await population(batchId)).toBe(995);
      });

      it('stays limited to the own entry', async () => {
        const { id } = await yesterday();
        expect(await world.one(second, correct(id, { mortality: 2, clientEditedAt: EVENING }))).toMatchObject(
          {
            error: { code: 'FORBIDDEN_ROLE', details: [{ issue: 'notOwnEntry' }] },
          },
        );
      });

      it('replaces a later correction of the owner, and keeps that value', async () => {
        const { batchId, id } = await yesterday();
        await world.one(owner, correct(id, { mortality: 4, reason: 'গণনা' }));
        const result = await world.one(worker, correct(id, { mortality: 2, clientEditedAt: EVENING }));
        expect(result).toMatchObject({ status: 'CONFLICT_FLAGGED', serverVersion: 3 });
        expect(await conflictsOf(id)).toMatchObject([{ field: 'mortality', prevValue: 4, newValue: 2 }]);
        expect(await population(batchId)).toBe(998);
      });

      it('counts for a cause of death too', async () => {
        const { id: entryId } = await yesterday();
        const cause = (clientCreatedAt?: string) =>
          op(tenant, 'mortality_detail', 'INSERT', uuid7(), {
            entryId,
            causeId: CAUSE,
            count: 1,
            clientCreatedAt,
          });
        expect(await world.one(worker, cause())).toMatchObject({ error: { code: 'FORBIDDEN_ROLE' } });
        expect((await world.one(worker, cause(EVENING))).status).toBe('APPLIED');
      });

      it('counts for a power outage too', async () => {
        const { id: ownFarm } = await world.create(owner, '/farms', FARM);
        await world.join(owner, evening, 'WORKER', [ownFarm]);
        const id = uuid7();
        const times = { startAt: '2026-12-26T10:00:00Z', endAt: '2026-12-26T11:00:00Z' };
        await world.one(evening, op(tenant, 'power_outage', 'INSERT', id, { farmId: ownFarm, ...times }));
        await world.admin.powerOutage.update({ where: { id }, data: { createdAt: '2026-12-27T15:00:00Z' } });
        const fix = (payload: Body) =>
          op(tenant, 'power_outage', 'UPDATE', id, payload, {
            baseVersion: 2,
            changedFields: ['generatorMinutes'],
          });
        expect(await world.one(evening, fix({ generatorMinutes: 30 }))).toMatchObject({
          error: { code: 'FORBIDDEN_ROLE', details: [{ issue: 'pastDay' }] },
        });
        const made = await world.one(evening, fix({ generatorMinutes: 30, clientEditedAt: EVENING }));
        expect(made.status).toBe('APPLIED');
      });
    });

    it('ends an outage that another worker started', async () => {
      const id = uuid7();
      const start = op(tenant, 'power_outage', 'INSERT', id, { farmId, startAt: '2026-12-27T17:00:00Z' });
      expect((await world.one(worker, start)).status).toBe('APPLIED');
      const end = { endAt: '2026-12-27T18:00:00Z', fuelCost: '300' };
      const result = await world.one(
        second,
        op(tenant, 'power_outage', 'UPDATE', id, end, { baseVersion: 1, changedFields: Object.keys(end) }),
      );
      expect(result).toMatchObject({ status: 'APPLIED', serverVersion: 2 });
    });
  });

  describe('farms, units and batches', () => {
    it('creates a farm, unit, batch and record made offline, in outbox order', async () => {
      const [farm, unit, batch] = [uuid7(), uuid7(), uuid7()];
      const area = { value: '10', unit: 'DECIMAL' };
      const ops = [
        op(tenant, 'farm', 'INSERT', farm, FARM),
        op(tenant, 'unit', 'INSERT', unit, { farmId: farm, name: 'পুকুর', type: 'POND', area }),
        op(tenant, 'unit', 'ACTION', unit, { action: 'CHANGE_STATUS', status: 'PREPARING' }),
        op(tenant, 'batch', 'INSERT', batch, {
          farmId: farm,
          unitId: unit,
          speciesId: BROILER,
          startDate: TODAY,
          initialQty: 500,
          unitCost: '40',
        }),
        record(batch, { mortality: 1 }),
      ];
      const results = await world.push(owner, ops);
      expect(results.map((r) => r.status)).toEqual(Array(5).fill('APPLIED'));
      expect(results[3]?.serverRow).toMatchObject({
        code: expect.stringMatching(/^BR-2612-/),
        unitCost: '40.00',
      });
      expect(await population(batch)).toBe(499);

      // A child sent before its parent waits for it (SyncProtocol §4.2).
      const orphan = op(tenant, 'unit', 'INSERT', uuid7(), {
        farmId: uuid7(),
        name: 'ক',
        type: 'POND',
        area,
      });
      for (const waiting of [orphan, record(uuid7()), op(tenant, 'farm', 'UPDATE', uuid7(), { name: 'ক' })]) {
        expect(await world.one(owner, waiting)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      }
    });

    it('deletes a farm once, and refuses what belongs to it afterwards', async () => {
      const { id } = await world.create(owner, '/farms', FARM);
      const gone = () => op(tenant, 'farm', 'DELETE', id);
      expect((await world.one(owner, gone())).status).toBe('APPLIED');
      expect((await world.one(owner, gone())).status).toBe('DUPLICATE');
      const area = { value: '10', unit: 'DECIMAL' };
      const unit = op(tenant, 'unit', 'INSERT', uuid7(), { farmId: id, name: 'ক', type: 'POND', area });
      expect(await world.one(owner, unit)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    });
  });

  describe('permissions, checked per op', () => {
    it('applies the role and the farms of the member', async () => {
      const id = await newBatch();
      const other = (await world.create(owner, '/farms', FARM)).id;
      const elsewhere = (await world.batch(owner, other)).id;
      expect(await world.one(accountant, record(id))).toMatchObject({ error: { code: 'FORBIDDEN_ROLE' } });
      expect(await world.one(worker, op(tenant, 'farm', 'INSERT', uuid7(), FARM))).toMatchObject({
        error: { code: 'FORBIDDEN_ROLE' },
      });
      expect(await world.one(worker, record(elsewhere))).toMatchObject({ error: { code: 'FORBIDDEN_FARM' } });
      expect(await world.one(worker, record(id, { enteredBy: second.userId }))).toMatchObject({
        error: { details: [{ field: 'enteredBy', issue: 'notTheUser' }] },
      });
    });

    it('keeps other tenants out', async () => {
      const id = await newBatch();
      const stranger = await world.signUp();
      expect(await world.one(stranger, record(id))).toMatchObject({
        error: { code: 'FORBIDDEN_ROLE', details: [{ field: 'tenantId', issue: 'notAMember' }] },
      });
      const inOwnTenant = op(stranger.tenantId, 'daily_record', 'UPSERT', uuid7(), day(id));
      expect(await world.one(stranger, inOwnTenant)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
    });

    it('never answers with money to a member who may not see it (AC-12)', async () => {
      const id = uuid7();
      const startAt = '2026-12-27T18:10:00Z';
      await world.create(owner, `/farms/${farmId}/power-outages`, { id, startAt, fuelCost: '440' });
      await world
        .call(owner, 'patch', `/power-outages/${id}`, tenant)
        .send({ version: 1, fuelLitres: '4' })
        .expect(200);
      const end = { endAt: '2026-12-27T18:30:00Z' };
      const over = { baseVersion: 1, changedFields: ['endAt'] };
      const result = await world.one(worker, op(tenant, 'power_outage', 'UPDATE', id, end, over));
      expect(result).toMatchObject({ status: 'MERGED', serverRow: { fuelLitres: '4.00' } });
      expect(JSON.stringify(result)).not.toContain('fuelCost');
    });
  });

  describe('the request', () => {
    it('answers a bad op by itself, in its place', async () => {
      const id = await newBatch();
      const results = await world.push(worker, [
        'nonsense',
        { ...record(id), id: 'x' },
        op(tenant, 'expense', 'INSERT', uuid7()),
        record(id, { mortality: -1 }),
        record(id, { unknown: 1 }),
        op(tenant, 'daily_record', 'UPDATE', uuid7(), {}, { changedFields: [] }),
        record(id, { mortality: 1 }),
      ]);
      expect(results.map((r) => r.error?.code ?? r.status)).toEqual([
        ...Array<string>(6).fill('VALIDATION_FAILED'),
        'APPLIED',
      ]);
      expect(results[0]?.opId).toBeNull();
      expect(results[3]?.error?.details).toEqual([{ field: 'mortality', issue: 'min' }]);
    });

    it('refuses another device, another protocol, and more than 500 ops', async () => {
      await world.pushRequest(worker, [], { deviceId: uuid7() }).expect(401);
      await world.pushRequest(worker, [], { protocolVersion: 2 }).expect(400);
      await world.pushRequest(worker, Array(501).fill({})).expect(400);
      const { body } = await world.pushRequest(worker, []).expect(200);
      expect(body.data).toMatchObject({ results: [], serverTime: new Date(NOW).toISOString() });
      expect(body.data.serverToken).toMatch(/^s_[0-9a-f]{15}$/);
    });

    it('takes up to 2 MB here and 100 KB elsewhere', async () => {
      const big = (bytes: number) => [{ payload: { notes: 'x'.repeat(bytes) } }];
      await world.pushRequest(worker, big(1_900_000)).expect(200);
      await world.pushRequest(worker, big(2_200_000)).expect(413);
      const farm = { ...FARM, address: 'x'.repeat(200_000) };
      await world.call(owner, 'post', '/farms', tenant).send(farm).expect(413);
    });

    it('S8: reports a clock that is two days off and keeps the day of the record', async () => {
      const id = await newBatch();
      const sent = record(id, { mortality: 1 });
      const clientTime = '2026-12-29T19:00:00Z';
      const { body } = await world.pushRequest(worker, [sent], { clientTime }).expect(200);
      expect(body.data).toMatchObject({ clientTimeSkew: true, results: [{ status: 'APPLIED' }] });
      const stored = await world.admin.dailyRecordEntry.findUniqueOrThrow({
        where: { id: sent['id'] as string },
      });
      expect(stored.recordDate.toISOString().slice(0, 10)).toBe(TODAY);
      expect((await world.pushRequest(worker, []).expect(200)).body.data.clientTimeSkew).toBe(false);
    });

    it('S5: applies 200 records well within the 20 s of NFR-PRF-03', async () => {
      const batches = await Promise.all(Array.from({ length: 10 }, () => newBatch()));
      const ops = Array.from({ length: 200 }, (_, i) =>
        record(batches[i % 10] ?? '', { mortality: 1, feed: [{ qty: '1', qtyUnit: 'KG' }] }),
      );
      const started = performance.now();
      const results = await world.push(worker, ops);
      const seconds = (performance.now() - started) / 1000;
      expect(results.filter((r) => r.status !== 'APPLIED')).toEqual([]);
      // The transfer of about 100 KB on 3G takes the rest.
      expect(seconds).toBeLessThan(16);
      process.stdout.write(`S5: 200 ops in ${seconds.toFixed(1)} s\n`);
    });
  });
});
