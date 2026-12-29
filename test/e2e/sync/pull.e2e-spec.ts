import { uuid7 } from '../../../src/shared';
import {
  type Body,
  type Change,
  FARM,
  op,
  type Page,
  type Phone,
  SyncWorld,
  TODAY,
} from '../../helpers/sync-world';

/** B18 pull and status (SyncProtocol §5; FR-SYN-04, NFR-SEC-10, AC-11, AC-12, AC-22; scenario S4). */
describe('Sync pull (B18) over HTTP', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let limited: Phone;
  let tenant: string;
  let farmId: string;
  let otherFarm: string;
  let shed: { id: string; unitId: string };
  let secondShed: { id: string; unitId: string };
  let elsewhere: { id: string; unitId: string };

  const ids = (page: Page, entity: string): string[] =>
    page.changes.filter((c) => c.entity === entity).map((c) => c.id);
  const rowOf = (page: Page, entity: string, id: string): Body =>
    page.changes.find((c) => c.entity === entity && c.id === id)?.row ?? {};
  const record = (who: Phone, batchId: string, body: Body = {}) =>
    world.one(who, op(tenant, 'daily_record', 'UPSERT', uuid7(), { batchId, recordDate: TODAY, ...body }));

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    worker = await world.signUp();
    limited = await world.signUp();
    tenant = owner.tenantId;
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarm = (await world.create(owner, '/farms', FARM)).id;
    shed = await world.batch(owner, farmId);
    secondShed = await world.batch(owner, farmId);
    elsewhere = await world.batch(owner, otherFarm);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, limited, 'WORKER', [farmId], [shed.unitId]);
    for (const b of [shed, secondShed, elsewhere]) await record(owner, b.id, { mortality: 2, tempC: '33' });
    await world.create(owner, `/farms/${farmId}/power-outages`, {
      startAt: '2026-12-25T10:00:00Z',
      endAt: '2026-12-25T12:00:00Z',
      fuelCost: '440',
    });
  }, 120_000);

  afterAll(() => world?.stop());

  it('gives a new device everything the owner has, as in REST', async () => {
    const page = await world.pull(owner);
    expect(page).toMatchObject({
      hasMore: false,
      fullResync: false,
      revokedScopes: [],
      minAppVersion: '1.0.0',
    });
    expect(page).toHaveProperty('catalogVersion');
    expect(ids(page, 'farm').sort()).toEqual([farmId, otherFarm].sort());
    expect(ids(page, 'batch').sort()).toEqual([shed.id, secondShed.id, elsewhere.id].sort());
    expect(ids(page, 'daily_record_day')).toContain(`${shed.id}:${TODAY}`);
    const seqs = page.changes.map((c) => c.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    const batch = (await world.call(owner, 'get', `/batches/${shed.id}`, tenant).expect(200)).body.data;
    expect(rowOf(page, 'batch', shed.id)).toEqual(batch);
    const kpis = (await world.call(owner, 'get', `/batches/${shed.id}/kpis`, tenant).expect(200)).body.data;
    expect(rowOf(page, 'batch_kpi', shed.id)).toEqual({ ...kpis, batchId: shed.id });
    const unit = (await world.call(owner, 'get', `/units/${shed.unitId}`, tenant).expect(200)).body.data;
    expect(rowOf(page, 'unit', shed.unitId)).toEqual(unit);
  });

  it('gives a worker only the assigned farm or shed, and no money (FR-SYN-04, AC-12)', async () => {
    const page = await world.pull(worker);
    expect(ids(page, 'farm')).toEqual([farmId]);
    expect(ids(page, 'batch').sort()).toEqual([shed.id, secondShed.id].sort());
    expect(ids(page, 'daily_record')).toHaveLength(2);
    expect(ids(page, 'power_outage')).toHaveLength(1);
    const text = JSON.stringify(page);
    for (const money of ['unitCost', 'extraCosts', 'placementCost', 'fuelCost', 'costToDate', 'finance']) {
      expect(text).not.toContain(`"${money}"`);
    }
    const one = await world.pull(limited);
    expect(ids(one, 'unit')).toEqual([shed.unitId]);
    expect(ids(one, 'batch')).toEqual([shed.id]);
    expect(ids(one, 'batch_kpi')).toEqual([shed.id]);
    expect(ids(one, 'daily_record_day')).toEqual([`${shed.id}:${TODAY}`]);
    expect(JSON.stringify(one)).not.toContain(secondShed.id);
  });

  it('pages without losing or repeating a row', async () => {
    const whole = await world.pull(owner);
    const seen: Change[] = [];
    let page = await world.pull(owner, undefined, 3);
    for (let guard = 0; guard < 50; guard += 1) {
      expect(page.changes.length).toBeLessThanOrEqual(3);
      seen.push(...page.changes);
      if (!page.hasMore) break;
      page = await world.pull(owner, page.nextToken, 3);
    }
    expect(seen).toEqual(whole.changes);
    expect(page.nextToken).toBe(whole.nextToken);
  });

  it('then sends only what changed', async () => {
    const { nextToken } = await world.pull(worker);
    expect(await world.pull(worker, nextToken)).toMatchObject({ changes: [], nextToken, hasMore: false });
    await record(owner, elsewhere.id);
    expect((await world.pull(worker, nextToken)).changes).toEqual([]);

    const saved = await record(owner, shed.id, { mortality: 1 });
    const page = await world.pull(worker, nextToken);
    expect(page.changes.map((c) => c.entity).sort()).toEqual([
      'batch_kpi',
      'daily_record',
      'daily_record_day',
    ]);
    expect(rowOf(page, 'daily_record_day', `${shed.id}:${TODAY}`)).toMatchObject({
      mortality: 3,
      entryCount: 2,
    });
    expect(rowOf(page, 'daily_record', saved['id'] as string)).toMatchObject({
      mortality: 1,
      enteredBy: { id: owner.userId },
    });
  });

  it('waits for a write that is still open instead of skipping it', async () => {
    const { nextToken } = await world.pull(owner);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let written = (): void => undefined;
    const started = new Promise<void>((resolve) => (written = resolve));
    const slow = world.admin.$transaction(async (tx) => {
      await tx.farm.update({ where: { id: farmId }, data: { address: 'ধীর' } });
      written();
      await held;
    });
    await started;
    await world
      .call(owner, 'patch', `/farms/${otherFarm}`, tenant)
      .send({ version: 1, address: 'দ্রুত' })
      .expect(200);
    const pulling = world.pull(owner, nextToken);
    setTimeout(release, 300);
    expect(ids(await pulling, 'farm')).toEqual([farmId, otherFarm]);
    await slow;
  });

  it('tells about a deleted farm and its units', async () => {
    const { id } = await world.create(owner, '/farms', FARM);
    const area = { value: '10', unit: 'DECIMAL' };
    const unit = await world.create(owner, `/farms/${id}/units`, { name: 'ক', type: 'POND', area });
    const { nextToken } = await world.pull(owner);
    await world.call(owner, 'delete', `/farms/${id}`, tenant).expect(204);
    const { changes } = await world.pull(owner, nextToken);
    expect(changes.map(({ entity, id: i, op: o }) => [entity, i, o]).sort()).toEqual([
      ['farm', id, 'DELETE'],
      ['unit', unit.id, 'DELETE'],
    ]);
    expect(changes[0]).not.toHaveProperty('row');
  });

  it('starts again when the access changed, and says so in the status', async () => {
    const phone = await world.signUp();
    await world.join(owner, phone, 'WORKER', [farmId]);
    const { nextToken } = await world.pull(phone);
    const status = async (since: string) =>
      (await world.call(phone, 'get', `/sync/status?since=${since}`).expect(200)).body.data as Body;
    expect(await status(nextToken)).toMatchObject({ fullResyncRequired: false, protocolVersion: 1 });

    const member = await world.admin.membership.findFirstOrThrow({
      where: { userId: phone.userId, tenantId: tenant },
    });
    await world.admin.farmAccess.create({
      data: { id: uuid7(), tenantId: tenant, membershipId: member.id, farmId: otherFarm },
    });
    expect(await status(nextToken)).toMatchObject({ fullResyncRequired: true });
    const again = await world.pull(phone, nextToken);
    expect(again).toMatchObject({ fullResync: true, revokedScopes: [] });
    expect(ids(again, 'farm').sort()).toEqual([farmId, otherFarm].sort());
    expect(await world.pull(phone, again.nextToken)).toMatchObject({ fullResync: false, changes: [] });

    await world.admin.membership.update({ where: { id: member.id }, data: { status: 'DEACTIVATED' } });
    expect(await world.pull(phone, again.nextToken)).toMatchObject({
      fullResync: true,
      changes: [],
      revokedScopes: [{ tenantId: tenant, reason: 'ACCESS_ENDED' }],
    });
  });

  it('S4: tells the devices of a tenant whose consent was withdrawn, once', async () => {
    const grantor = await world.signUp();
    const { nextToken } = await world.pull(owner);
    await world.admin.revocationMarker.create({
      data: {
        id: uuid7(),
        granteeTenantId: tenant,
        grantorTenantId: grantor.tenantId,
        createdAt: world.clock.now(),
      },
    });
    const page = await world.pull(owner, nextToken);
    expect(page.revokedScopes).toEqual([{ tenantId: grantor.tenantId, reason: 'CONSENT_REVOKED' }]);
    expect((await world.pull(owner, page.nextToken)).revokedScopes).toEqual([]);
    expect((await world.pull(grantor)).revokedScopes).toEqual([]);
  });

  it('covers every tenant of the user, each with its own role (AC-22)', async () => {
    const both = await world.signUp();
    const own = (await world.create(both, '/farms', FARM)).id;
    const ownBatch = await world.batch(both, own);
    await world.join(owner, both, 'WORKER', [farmId]);
    const page = await world.pull(both);
    expect(ids(page, 'farm').sort()).toEqual([farmId, own].sort());
    expect(rowOf(page, 'batch', ownBatch.id)).toHaveProperty('unitCost', '40.00');
    expect(rowOf(page, 'batch', shed.id)).toHaveProperty('population');
    expect(rowOf(page, 'batch', shed.id)).not.toHaveProperty('unitCost');
  });

  it('leaves batches closed more than 180 days ago off the phones of workers', async () => {
    const old = await world.batch(owner, farmId, { initialQty: 5 });
    await record(worker, old.id, { mortality: 5 });
    const close = (closedAt: string) =>
      world.admin.batch.update({
        where: { id: old.id },
        data: { status: 'CLOSED', closedAt: new Date(closedAt), closeGraceUntil: new Date(closedAt) },
      });
    await close('2026-07-10T00:00:00Z');
    expect(ids(await world.pull(worker), 'batch')).toContain(old.id);
    await close('2026-06-20T00:00:00Z');
    expect(JSON.stringify(await world.pull(worker))).not.toContain(old.id);
    expect(ids(await world.pull(owner), 'batch')).toContain(old.id);
  });

  it('refuses a token it did not make, and takes one of a restored database as a new start', async () => {
    await world.call(owner, 'get', '/sync/pull?since=abc').expect(400);
    await world.call(owner, 'get', '/sync/pull?limit=501').expect(400);
    const { nextToken } = await world.pull(owner);
    const ahead = nextToken.replace(/^s_0/, 's_1');
    expect(await world.pull(owner, ahead)).toMatchObject({ fullResync: true });
  });
});
