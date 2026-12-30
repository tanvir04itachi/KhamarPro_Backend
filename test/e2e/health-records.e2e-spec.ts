import { uuid7 } from '../../src/shared';
import { type Body, FARM, NOW, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

const VACCINE_PRODUCT = '0193d000-0007-7000-8000-000000000001';
type Saved = Body & { id: string; version: number };
type Task = Saved & { itemKey: string; dueDate: string; status: string };

/** B23 schedules, tasks and health records (APIEndpoint §14; FR-HLT-01, -02, -04, -05). */
describe('Schedules and health records (B23) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let manager: Phone;
  let worker: Phone;
  let vet: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;
  let supplierId: string;

  const send = (who: Phone, path: string, body: Body = {}, tenantId = owner.tenantId) =>
    world.call(who, 'post', path, tenantId).send(body);
  const read = async <T = Body>(path: string, who = owner, tenantId = owner.tenantId): Promise<T> =>
    (await world.call(who, 'get', path, tenantId).expect(200)).body.data as T;
  /** Of 1000 birds, 18 days old today. */
  const newBatch = async (body: Body = {}): Promise<string> => (await world.batch(owner, farmId, body)).id;
  const schedule = (batchId: string, who = owner) => read<Task[]>(`/batches/${batchId}/schedule`, who);
  const taskOf = async (batchId: string, itemKey: string): Promise<Task> => {
    const task = (await schedule(batchId)).find((t) => t.itemKey === itemKey && t.status === 'PENDING');
    if (!task) throw new Error(`no open ${itemKey}`);
    return task;
  };
  const newItem = async (body: Body = {}): Promise<string> =>
    (
      await world.create(owner, '/inventory/items', {
        name: 'গামবোরো ভ্যাকসিন',
        category: 'VACCINE',
        unit: 'DOSE',
        dosesPerVial: 1000,
        ...body,
      })
    ).id;
  const buy = (itemId: string, vials: string, unitPrice: string, over: Body = {}, line: Body = {}) =>
    world.create(owner, '/inventory/purchases', {
      farmId,
      supplierId,
      purchaseDate: '2026-12-11',
      lines: [{ itemId, qty: vials, qtyUnit: 'VIAL', unitPrice, ...line }],
      paymentStatus: 'PAID',
      paymentMethod: 'CASH',
      ...over,
    });
  const given = (over: Body = {}): Body => ({
    type: 'VACCINATION',
    eventDate: TODAY,
    productName: 'Gumboro',
    route: 'DRINKING_WATER',
    ...over,
  });
  const give = (batchId: string, body: Body, who = owner) =>
    send(who, `/batches/${batchId}/health-events`, body);
  const gave = async (batchId: string, body: Body, who = owner): Promise<Saved> =>
    (await give(batchId, body, who).expect(201)).body.data as Saved;
  const issueOf = (res: { body: Body }): unknown => (res.body['error'] as { details: Body[] }).details[0];
  const stockOf = async (itemId: string): Promise<Body | undefined> =>
    (await read<{ items: Body[] }>(`/inventory/stock?farmId=${farmId}`)).items.find(
      (i) => i['itemId'] === itemId,
    );
  const financeOf = async (batchId: string): Promise<Body> =>
    (await read<{ finance: Body }>(`/batches/${batchId}/kpis`)).finance;
  const OVERRIDE = { negativeStockOverride: { reason: 'বিল পরে লেখা হবে' } };

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, manager, worker] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [vet, accountant, stranger] = [await world.signUp(), await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    supplierId = (await world.create(owner, '/suppliers', { type: 'MEDICINE', name: 'করিম ফার্মা' })).id;
    await world.join(owner, manager, 'MANAGER', [farmId]);
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, vet, 'VET', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
  }, 180_000);

  afterEach(() => world.clock.set(NOW));
  afterAll(() => world?.stop());

  describe('the schedule of a batch (FR-HLT-02)', () => {
    it('comes with the batch, from the template', async () => {
      const unit = await world.create(owner, `/farms/${farmId}/units`, {
        name: 'শেড',
        type: 'SHED',
        capacity: 1200,
        area: { value: '1200', unit: 'SQFT' },
      });
      const body = {
        id: uuid7(),
        farmId,
        unitId: unit.id,
        speciesId: '0193d000-0001-7000-8000-000000000001',
        startDate: '2026-12-10',
        initialQty: 1000,
        unitCost: '40',
      };
      const placed = await world.create(owner, '/batches', body);
      expect(placed['scheduleTaskCount']).toBe(8);
      expect(await world.create(owner, '/batches', body)).toEqual(placed);

      const tasks = await schedule(placed.id);
      expect(tasks.map((t) => [t.itemKey, t.dueDate, t['dueUntil'], t['overdue']])).toEqual([
        ['BROODING_CHECK', '2026-12-11', '2026-12-13', true],
        ['NEWCASTLE', '2026-12-15', '2026-12-17', true],
        ['GUMBORO', '2026-12-20', '2026-12-24', true],
        ['BOOSTER', '2026-12-28', '2026-12-31', false],
        ['WEEKLY_WEIGHING', '2026-12-31', null, false],
        ['WEEKLY_WEIGHING', '2027-01-07', null, false],
        ['WEEKLY_WEIGHING', '2027-01-14', null, false],
        ['WEEKLY_WEIGHING', '2027-01-21', null, false],
      ]);
      expect(tasks[2]).toMatchObject({
        batchId: placed.id,
        batchCode: placed['code'],
        farmId,
        unitId: unit.id,
        day: 10,
        kind: 'VACCINATION',
        nameBn: 'গামবোরো টিকা',
        plannedDate: '2026-12-20',
        status: 'PENDING',
        doneAt: null,
        healthEventId: null,
      });
      expect((await read<Body>(`/batches/${placed.id}`))['scheduleTaskCount']).toBeUndefined();
    });

    it('moves with a corrected day of placement', async () => {
      const id = await newBatch();
      const booster = await taskOf(id, 'BOOSTER');
      await send(manager, `/schedule-tasks/${booster.id}/reschedule`, {
        newDueDate: '2026-12-30',
        reason: 'গরম',
      }).expect(200);
      const brooding = await taskOf(id, 'BROODING_CHECK');
      await send(worker, `/schedule-tasks/${brooding.id}/complete`).expect(200);
      const { version } = await read<Saved>(`/batches/${id}`);
      await world
        .call(owner, 'patch', `/batches/${id}`, owner.tenantId)
        .send({ version, startDate: '2026-12-12', reason: 'ভুল তারিখ' })
        .expect(200);
      const by = Object.fromEntries((await schedule(id)).map((t) => [`${t.itemKey}-${String(t['day'])}`, t]));
      expect(by['GUMBORO-10']).toMatchObject({ dueDate: '2026-12-22', dueUntil: '2026-12-26' });
      expect(by['BROODING_CHECK-1']).toMatchObject({ status: 'DONE', dueDate: '2026-12-11' });
      // Moved by hand: the date stays, the plan does not.
      expect(by['BOOSTER-18']).toMatchObject({ dueDate: '2026-12-30', plannedDate: '2026-12-30' });
      expect(by['WEEKLY_WEIGHING-21']).toMatchObject({ dueDate: '2027-01-02' });
    });

    it('grows as the weekly tasks are done', async () => {
      world.clock.set('2026-12-20T04:00:00Z');
      const id = await newBatch();
      const weekly = async () => (await schedule(id)).filter((t) => t.itemKey === 'WEEKLY_WEIGHING');
      expect(await weekly()).toHaveLength(4);
      world.clock.set(NOW);
      await send(owner, `/schedule-tasks/${(await weekly())[0]?.id}/complete`).expect(200);
      expect((await weekly()).map((t) => t.dueDate)).toEqual([
        '2026-12-24',
        '2026-12-31',
        '2027-01-07',
        '2027-01-14',
        '2027-01-21',
      ]);
    });
  });

  describe('task lists (M-20, W-30)', () => {
    it('for today, the week and what is late, page by page', async () => {
      const id = await newBatch();
      const mine = async (query: string, who = owner): Promise<string[]> =>
        (await read<Task[]>(`/schedule-tasks?farmId=${farmId}&limit=100${query}`, who))
          .filter((t) => t['batchId'] === id)
          .map((t) => t.itemKey);
      expect(await mine('&due=TODAY')).toEqual(['BOOSTER']);
      expect(await mine('&due=WEEK', worker)).toEqual(['BOOSTER', 'WEEKLY_WEIGHING']);
      expect(await mine('&due=OVERDUE', vet)).toEqual(['BROODING_CHECK', 'NEWCASTLE', 'GUMBORO']);
      expect(await mine('&from=2026-12-15&to=2026-12-20&status=PENDING')).toEqual(['NEWCASTLE', 'GUMBORO']);
      await send(owner, `/schedule-tasks/${(await taskOf(id, 'BROODING_CHECK')).id}/complete`).expect(200);
      expect(await mine('&due=OVERDUE')).toEqual(['NEWCASTLE', 'GUMBORO']);
      expect(await mine('&status=DONE')).toEqual(['BROODING_CHECK']);

      const seen: string[] = [];
      let cursor = '';
      do {
        const res = await world
          .call(owner, 'get', `/schedule-tasks?limit=5${cursor && `&cursor=${cursor}`}`, owner.tenantId)
          .expect(200);
        seen.push(...(res.body.data as Task[]).map((t) => t.id));
        cursor = (res.body.meta as { nextCursor: string | null }).nextCursor ?? '';
      } while (cursor);
      const running = await world.admin.scheduleTask.count({
        where: { tenantId: owner.tenantId, batch: { status: 'ACTIVE' } },
      });
      expect([seen.length, new Set(seen).size]).toEqual([running, running]);
    });

    it('refuses mixed filters and shows nobody the farms of others', async () => {
      for (const query of [
        'due=TODAY&from=2026-12-01',
        'from=2026-12-02&to=2026-12-01',
        'due=OVERDUE&status=DONE',
      ]) {
        await world.call(owner, 'get', `/schedule-tasks?${query}`, owner.tenantId).expect(400);
      }
      const other = (await world.create(owner, '/farms', FARM)).id;
      const { id } = await world.batch(owner, other);
      const task = await taskOf(id, 'BOOSTER');
      expect((await read<Task[]>('/schedule-tasks?limit=100', worker)).some((t) => t['batchId'] === id)).toBe(
        false,
      );
      await world.call(worker, 'get', `/schedule-tasks?farmId=${other}`, owner.tenantId).expect(404);
      await send(worker, `/schedule-tasks/${task.id}/complete`).expect(404);
      await send(manager, `/schedule-tasks/${task.id}/skip`, { reason: 'x' }).expect(404);
      await send(stranger, `/schedule-tasks/${task.id}/complete`, {}, stranger.tenantId).expect(404);
      expect(await read<Task[]>('/schedule-tasks', stranger, stranger.tenantId)).toEqual([]);
    });
  });

  describe('moving and skipping (FR-HLT-05, M-57)', () => {
    it('moves the vaccinations that follow, as shown before', async () => {
      const id = await newBatch({ startDate: TODAY });
      const [newcastle, before] = [await taskOf(id, 'NEWCASTLE'), await schedule(id)];
      const path = `/schedule-tasks/${newcastle.id}`;
      const { moves } = await read<{ moves: Body[] }>(`${path}/reschedule-impact?newDueDate=2027-01-04`, vet);
      expect(moves.map((m) => [m['nameEn'], m['from'], m['to']])).toEqual([
        [newcastle['nameEn'], '2027-01-02', '2027-01-04'],
        ['Gumboro vaccination', '2027-01-07', '2027-01-09'],
        [expect.any(String), '2027-01-15', '2027-01-17'],
      ]);
      expect(await schedule(id)).toEqual(before);

      const body = { newDueDate: '2027-01-04', reason: 'হালকা ঠান্ডা' };
      const moved = (await send(vet, `${path}/reschedule`, body).expect(200)).body.data as Task;
      expect(moved).toMatchObject({
        dueDate: '2027-01-04',
        dueUntil: '2027-01-04',
        plannedDate: '2027-01-02',
        status: 'PENDING',
        rescheduleReason: 'হালকা ঠান্ডা',
        rescheduledBy: vet.userId,
        version: newcastle.version + 1,
        moves,
      });
      // Sent again: nothing moves twice.
      expect((await send(vet, `${path}/reschedule`, body).expect(200)).body.data).toEqual({
        ...moved,
        moves: [],
      });
      expect((await taskOf(id, 'BOOSTER')).dueDate).toBe('2027-01-17');
      expect((await schedule(id)).filter((t) => t['kind'] === 'SAMPLING')).toEqual(
        before.filter((t) => t['kind'] === 'SAMPLING'),
      );
      const past = await send(owner, `${path}/reschedule`, { newDueDate: '2026-12-27', reason: 'x' }).expect(
        400,
      );
      expect(issueOf(past)).toMatchObject({ field: 'newDueDate', issue: 'inPast' });
      await send(owner, `${path}/reschedule`, { newDueDate: '2027-01-05' }).expect(400);
      await send(worker, `${path}/reschedule`, body).expect(403);
    });

    it('skips with a reason, for good', async () => {
      const id = await newBatch();
      const { id: taskId } = await taskOf(id, 'NEWCASTLE');
      const skip = (who: Phone, body: Body) => send(who, `/schedule-tasks/${taskId}/skip`, body);
      await skip(owner, {}).expect(400);
      await skip(owner, { reason: ' ' }).expect(400);
      await skip(worker, { reason: 'x' }).expect(403);
      const skipped = (await skip(manager, { reason: 'হ্যাচারিতে দেওয়া' }).expect(200)).body.data as Task;
      expect(skipped).toMatchObject({
        status: 'SKIPPED',
        skipReason: 'হ্যাচারিতে দেওয়া',
        doneBy: manager.userId,
        doneAt: new Date(NOW).toISOString(),
        overdue: false,
      });
      expect((await skip(manager, { reason: 'হ্যাচারিতে দেওয়া' }).expect(200)).body.data).toEqual(skipped);
      const again = await give(id, given({ scheduleTaskId: taskId })).expect(400);
      expect(issueOf(again)).toMatchObject({ field: 'scheduleTaskId', issue: 'alreadySkipped' });
    });
  });

  describe('completing a task (FR-HLT-04)', () => {
    it('needs the record of a vaccination, not of a check', async () => {
      const id = await newBatch();
      const [check, gumboro] = [await taskOf(id, 'BROODING_CHECK'), await taskOf(id, 'GUMBORO')];
      const complete = (task: Task, body: Body = {}, who = worker) =>
        send(who, `/schedule-tasks/${task.id}/complete`, body);
      const done = (await complete(check).expect(200)).body.data;
      expect(done).toMatchObject({ status: 'DONE', doneBy: worker.userId, healthEventId: null });
      expect((await complete(check).expect(200)).body.data).toEqual(done);
      await complete(gumboro, {}, vet).expect(403);
      expect(issueOf(await complete(gumboro).expect(400))).toMatchObject({ issue: 'required' });

      const medicine = await gave(id, given({ type: 'TREATMENT', productName: 'ভিটামিন' }));
      const elsewhere = await gave(await newBatch(), given());
      const vaccine = await gave(id, given());
      const issue = async (healthEventId: string) => {
        const res = await complete(gumboro, { healthEventId }).expect(400);
        return (issueOf(res) as Body)['issue'];
      };
      expect(await issue(uuid7())).toBe('notFound');
      expect(await issue(elsewhere.id)).toBe('notFound');
      expect(await issue(medicine.id)).toBe('otherKind');
      await complete(gumboro, { healthEventId: vaccine.id }).expect(200);
      expect(await read(`/health-events/${vaccine.id}`)).toMatchObject({ scheduleTaskId: gumboro.id });
      const booster = await taskOf(id, 'BOOSTER');
      const taken = await complete(booster, { healthEventId: vaccine.id }).expect(400);
      expect(issueOf(taken)).toMatchObject({ issue: 'taken' });
    });
  });

  describe('health records (M-56, M-58)', () => {
    it('take the vaccine out of the stock, charge the batch and finish the task', async () => {
      const itemId = await newItem({ productId: VACCINE_PRODUCT });
      await buy(itemId, '3', '450', {}, { batchNo: 'VAX-99', expiryDate: '2027-06-30' });
      const id = await newBatch();
      const gumboro = await taskOf(id, 'GUMBORO');
      const body = {
        id: uuid7(),
        type: 'VACCINATION',
        eventDate: TODAY,
        scheduleTaskId: gumboro.id,
        itemId,
        qty: '1',
        qtyUnit: 'VIAL',
        dose: '1',
        doseUnit: 'drop',
        route: 'EYE_DROP',
      };
      const saved = await gave(id, body, worker);
      expect(saved).toMatchObject({
        id: body.id,
        batchId: id,
        itemId,
        productId: VACCINE_PRODUCT,
        productName: 'গামবোরো ভ্যাকসিন',
        batchNo: 'VAX-99',
        expiryDate: '2027-06-30',
        expired: false,
        dose: '1.000',
        qty: '1.000',
        administeredBy: worker.userId,
        scheduleTaskId: gumboro.id,
        negativeStock: false,
      });
      expect(saved).not.toHaveProperty('cost');
      expect(await read(`/health-events/${saved.id}`)).toMatchObject({ cost: '450.00' });
      expect(await gave(id, body, worker)).toEqual(saved);
      await give(id, { ...body, qty: '2' }, worker).expect(409);
      expect(await stockOf(itemId)).toMatchObject({ qtyOnHand: '2000.000', value: '900.00' });
      expect(await financeOf(id)).toMatchObject({
        feedCost: '0.00',
        healthCost: '450.00',
        costToDate: '40450.00',
      });
      expect((await schedule(id)).find((t) => t.id === gumboro.id)).toMatchObject({
        status: 'DONE',
        healthEventId: saved.id,
        doneBy: worker.userId,
      });
      expect(await read<Body[]>(`/batches/${id}/health-events?type=TREATMENT`)).toEqual([]);
      expect(await read<Body[]>(`/batches/${id}/health-events`, vet)).toMatchObject([{ id: saved.id }]);
    });

    it('take from the chosen lot only', async () => {
      const itemId = await newItem();
      await buy(itemId, '1', '400', {}, { batchNo: 'OLD', expiryDate: '2026-12-20' });
      await buy(
        itemId,
        '1',
        '500',
        { purchaseDate: '2026-12-15' },
        { batchNo: 'NEW', expiryDate: '2027-01-31' },
      );
      const lots = await read<Body[]>(`/inventory/items/${itemId}/lots?farmId=${farmId}`);
      const lotId = lots.find((l) => l['batchNo'] === 'NEW')?.['id'] as string;
      const id = await newBatch();
      const from = (over: Body) => given({ itemId, qty: '600', qtyUnit: 'DOSE', ...over });
      expect(await gave(id, from({ lotId }))).toMatchObject({ lotId, batchNo: 'NEW' });
      const short = await give(id, from({ lotId, ...OVERRIDE })).expect(422);
      expect(issueOf(short)).toMatchObject({
        issue: 'notEnoughInLot',
        available: '400.000',
        missing: '200.000',
      });
      expect(await gave(id, from({}))).toMatchObject({ lotId: null, batchNo: 'OLD', expired: true });
      expect(issueOf(await give(id, from({ lotId: uuid7() })).expect(400))).toMatchObject({ field: 'lotId' });
      expect(issueOf(await give(id, from({ lotId, batchNo: 'X' })).expect(400))).toMatchObject({
        issue: 'fromLot',
      });
      expect(await stockOf(itemId)).toMatchObject({ qtyOnHand: '800.000' });
    });

    it('may use more than there is only with a reason; the bill sets the cost later (BR-03)', async () => {
      const itemId = await newItem();
      const id = await newBatch();
      const body = given({ id: uuid7(), itemId, qty: '1', qtyUnit: 'VIAL' });
      expect((await give(id, body).expect(422)).body.error.code).toBe('INSUFFICIENT_STOCK');
      const res = await give(id, { ...body, ...OVERRIDE }).expect(201);
      expect(res.body.warnings).toMatchObject([{ code: 'NEGATIVE_STOCK_OVERRIDE' }]);
      expect(res.body.data).toMatchObject({ negativeStock: true, negativeStockReason: 'বিল পরে লেখা হবে' });
      await buy(itemId, '2', '300');
      expect(await read(`/health-events/${body['id'] as string}`)).toMatchObject({
        negativeStock: false,
        cost: '300.00',
      });
      expect(await financeOf(id)).toMatchObject({ healthCost: '300.00', costToDate: '40300.00' });
    });

    it('can be cancelled by a manager: stock, cost and task go back', async () => {
      const itemId = await newItem();
      await buy(itemId, '1', '450');
      const id = await newBatch();
      const gumboro = await taskOf(id, 'GUMBORO');
      const body = given({ id: uuid7(), itemId, qty: '1', qtyUnit: 'VIAL', scheduleTaskId: gumboro.id });
      const saved = await gave(id, body);
      const cancel = (who: Phone, reason?: string) =>
        send(who, `/health-events/${saved.id}/cancel`, reason ? { reason } : {});
      await cancel(manager).expect(400);
      for (const who of [worker, vet, accountant]) await cancel(who, 'ভুল').expect(403);
      const cancelled = (await cancel(manager, 'ভুল ব্যাচ').expect(200)).body.data;
      expect(cancelled).toMatchObject({
        cancelledBy: manager.userId,
        cancelReason: 'ভুল ব্যাচ',
        scheduleTaskId: null,
      });
      expect(cancelled).not.toHaveProperty('cost');
      expect(await read(`/health-events/${saved.id}`)).toMatchObject({ cost: '0.00' });
      expect((await cancel(manager, 'আবার').expect(200)).body.data).toEqual(cancelled);
      expect(await stockOf(itemId)).toMatchObject({ qtyOnHand: '1000.000', value: '450.00' });
      expect(await financeOf(id)).toMatchObject({ healthCost: '0.00', costToDate: '40000.00' });
      expect(await taskOf(id, 'GUMBORO')).toMatchObject({ id: gumboro.id, doneAt: null });
      // The phone sends the same record again: it stays cancelled.
      expect(await gave(id, body)).toMatchObject({ id: saved.id, cancelReason: 'ভুল ব্যাচ' });
      const complete = await send(owner, `/schedule-tasks/${gumboro.id}/complete`, {
        healthEventId: saved.id,
      });
      expect(issueOf(complete)).toMatchObject({ issue: 'cancelled' });
      expect(await gave(id, { ...body, id: uuid7() })).toMatchObject({ scheduleTaskId: gumboro.id });
    });

    it('refuse what does not fit together', async () => {
      const id = await newBatch();
      const [vaccine, feed] = [
        await newItem(),
        await newItem({ name: 'ফিড', category: 'FEED', unit: 'KG', dosesPerVial: null }),
      ];
      const weighing = await taskOf(id, 'WEEKLY_WEIGHING');
      const issue = async (over: Body) => issueOf(await give(id, given(over)).expect(400));
      const use = { qty: '1', qtyUnit: 'VIAL' };
      expect(await issue({ productName: null })).toMatchObject({ field: 'productName', issue: 'required' });
      expect(await issue({ itemId: vaccine })).toMatchObject({ field: 'qty', issue: 'required' });
      expect(await issue({ qty: '1' })).toMatchObject({ field: 'qtyUnit', issue: 'required' });
      expect(await issue({ dose: '1' })).toMatchObject({ field: 'doseUnit', issue: 'required' });
      expect(await issue({ itemId: uuid7(), ...use })).toMatchObject({ field: 'itemId', issue: 'notFound' });
      expect(await issue({ itemId: feed, qty: '1', qtyUnit: 'KG' })).toMatchObject({
        issue: 'otherCategory',
      });
      expect(await issue({ itemId: vaccine, ...use, type: 'TREATMENT' })).toMatchObject({
        issue: 'otherCategory',
      });
      expect(await issue({ itemId: vaccine, qty: '1', qtyUnit: 'KG' })).toMatchObject({
        issue: 'unitDoesNotFit',
      });
      expect(await issue({ productId: uuid7() })).toMatchObject({ field: 'productId', issue: 'notFound' });
      expect(await issue({ durationDays: 3 })).toMatchObject({ issue: 'notForVaccination' });
      expect(await issue({ administeredBy: stranger.userId })).toMatchObject({ field: 'administeredBy' });
      expect(await issue({ scheduleTaskId: weighing.id })).toMatchObject({ issue: 'otherKind' });
      expect(await issue({ type: 'POST_MORTEM' })).toMatchObject({ field: 'type' });
      expect(await issue({ eventDate: '2026-12-09' })).toMatchObject({ field: 'eventDate' });
      expect(await issue({ eventDate: '2026-12-29' })).toMatchObject({ field: 'eventDate' });
      expect(await read(`/batches/${id}/health-events`)).toEqual([]);
    });

    it('are written by those who treat, and late ones by a manager (BR-05)', async () => {
      const id = await newBatch();
      for (const who of [vet, accountant]) await give(id, given(), who).expect(403);
      await give(id, given(), stranger).expect(403);
      const late = await give(id, given({ eventDate: '2026-12-12' }), worker).expect(422);
      expect(late.body.error.code).toBe('BACKDATE_WINDOW_EXCEEDED');
      const saved = await gave(
        id,
        given({ eventDate: '2026-12-12', administeredBy: worker.userId }),
        manager,
      );
      expect(saved).toMatchObject({ administeredBy: worker.userId, createdBy: manager.userId });
      expect(await read(`/health-events/${saved.id}`)).toMatchObject({ cost: null });
      // The batch cannot have been placed after it.
      const { version } = await read<Saved>(`/batches/${id}`);
      const placed = await world
        .call(owner, 'patch', `/batches/${id}`, owner.tenantId)
        .send({ version, startDate: '2026-12-13', reason: 'x' })
        .expect(400);
      expect(issueOf(placed)).toMatchObject({ issue: 'afterFirstRecord', firstRecord: '2026-12-12' });
    });

    it('let one of two phones finish a task, and the stock is used once', async () => {
      const itemId = await newItem();
      await buy(itemId, '5', '100');
      const id = await newBatch();
      const { id: scheduleTaskId } = await taskOf(id, 'BOOSTER');
      const body = given({ itemId, qty: '1', qtyUnit: 'VIAL', scheduleTaskId });
      const both = await Promise.all([give(id, body, worker), give(id, body, manager)]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
      expect(await stockOf(itemId)).toMatchObject({ qtyOnHand: '4000.000' });
      expect(await financeOf(id)).toMatchObject({ healthCost: '100.00' });
    });
  });

  it('is read-only once the batch is closed and locked', async () => {
    const id = await newBatch();
    const [check, booster] = [await taskOf(id, 'BROODING_CHECK'), await taskOf(id, 'BOOSTER')];
    const saved = await gave(id, given());
    const hourAgo = new Date(new Date(NOW).getTime() - 3_600_000);
    await world.admin.batch.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: hourAgo, closeGraceUntil: hourAgo },
    });
    for (const [path, body] of [
      [`/batches/${id}/health-events`, given()],
      [`/health-events/${saved.id}/cancel`, { reason: 'x' }],
      [`/schedule-tasks/${check.id}/complete`, {}],
      [`/schedule-tasks/${booster.id}/skip`, { reason: 'x' }],
      [`/schedule-tasks/${booster.id}/reschedule`, { reason: 'x', newDueDate: '2027-01-02' }],
    ] as const) {
      expect((await send(owner, path, body).expect(410)).body.error.code).toBe('BATCH_CLOSED');
    }
    expect((await schedule(id)).some((t) => t['overdue'])).toBe(false);
    const open = await read<Task[]>('/schedule-tasks?limit=100');
    expect(open.some((t) => t['batchId'] === id)).toBe(false);
  });

  describe('offline', () => {
    const insert = (payload: Body, over: Body = {}) =>
      op(owner.tenantId, 'health_event', 'INSERT', uuid7(), payload, over);
    const act = (taskId: string, payload: Body) =>
      op(owner.tenantId, 'schedule_task', 'ACTION', taskId, payload);

    it('brings the schedule down and takes records and actions up', async () => {
      const { nextToken } = await world.pull(worker);
      const id = await newBatch();
      const first = await world.pull(worker, nextToken);
      const rows = first.changes.filter((c) => c.entity === 'schedule_task');
      expect(rows).toHaveLength(8);
      const rowOf = (key: string) => rows.find((c) => c.row?.['itemKey'] === key);
      const [check, gumboro, booster] = [rowOf('BROODING_CHECK'), rowOf('GUMBORO'), rowOf('BOOSTER')];
      expect(gumboro?.row).toMatchObject({ dueDate: '2026-12-20', status: 'PENDING' });
      expect(gumboro?.row).not.toHaveProperty('overdue');

      const record = insert({ batchId: id, ...given(), scheduleTaskId: gumboro?.id });
      const [added, done] = await world.push(worker, [
        record,
        act(check?.id ?? '', { action: 'COMPLETE', clientCreatedAt: '2026-12-27T05:00:00Z' }),
      ]);
      expect(added).toMatchObject({ status: 'APPLIED', serverRow: { scheduleTaskId: gumboro?.id } });
      expect(done).toMatchObject({ status: 'APPLIED', serverVersion: 2 });
      expect(await world.one(worker, record)).toMatchObject({ status: 'DUPLICATE' });

      const skip = act(booster?.id ?? '', { action: 'SKIP', reason: 'x' });
      expect(await world.one(worker, skip)).toMatchObject({ error: { code: 'FORBIDDEN_ROLE' } });
      const early = act(booster?.id ?? '', { action: 'COMPLETE', healthEventId: uuid7() });
      expect(await world.one(worker, early)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      const later = { action: 'RESCHEDULE', newDueDate: '2026-12-30', reason: 'ঠান্ডা' };
      expect(await world.one(vet, act(booster?.id ?? '', later))).toMatchObject({ status: 'APPLIED' });
      expect(await world.one(owner, act(booster?.id ?? '', { action: 'UNDO' }))).toMatchObject({
        error: { code: 'VALIDATION_FAILED' },
      });

      const { changes } = await world.pull(worker, first.nextToken);
      const state = (task?: string) => changes.find((c) => c.id === task)?.row;
      expect(state(check?.id)).toMatchObject({ status: 'DONE', doneAt: '2026-12-27T05:00:00.000Z' });
      expect(state(gumboro?.id)).toMatchObject({ status: 'DONE', healthEventId: record['id'] });
      expect(state(booster?.id)).toMatchObject({ status: 'PENDING', dueDate: '2026-12-30' });
      const event = changes.find((c) => c.entity === 'health_event');
      expect(event).toMatchObject({ id: record['id'], row: { productName: 'Gumboro', batchId: id } });
      expect(event?.row).not.toHaveProperty('cost');
    });

    it('waits for an item that has not arrived and warns about missing stock', async () => {
      const id = await newBatch();
      const itemId = uuid7();
      const use = { batchId: id, ...given(), itemId, qty: '1', qtyUnit: 'VIAL', ...OVERRIDE };
      expect(await world.one(manager, insert(use))).toMatchObject({ error: { code: 'PARENT_MISSING' } });
      const item = { name: 'ভ্যাকসিন', category: 'VACCINE', unit: 'DOSE', dosesPerVial: 500 };
      const results = await world.push(manager, [
        op(owner.tenantId, 'inventory_item', 'INSERT', itemId, item),
        insert(use),
      ]);
      expect(results).toMatchObject([
        { status: 'APPLIED' },
        { status: 'APPLIED', warnings: [{ code: 'NEGATIVE_STOCK_OVERRIDE' }] },
      ]);
      const elsewhere = insert({ ...use, batchId: uuid7() });
      expect(await world.one(manager, elsewhere)).toMatchObject({ error: { code: 'PARENT_MISSING' } });
    });
  });

  it('keeps the books balanced', async () => {
    const moved = await world.admin.stockMovement.groupBy({
      by: ['itemId'],
      where: { farmId },
      _sum: { qty: true, value: true },
    });
    for (const b of await world.admin.stockBalance.findMany({ where: { farmId } })) {
      const own = moved.find((m) => m.itemId === b.itemId)?._sum;
      expect([b.qtyOnHand.toFixed(3), b.value.toFixed(2)]).toEqual([
        own?.qty?.toFixed(3) ?? '0.000',
        own?.value?.toFixed(2) ?? '0.00',
      ]);
    }
    for (const { id, status } of await world.admin.batch.findMany({ where: { farmId } })) {
      if (status !== 'ACTIVE') continue;
      const kpi = await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } });
      expect(kpi.costToDate.toFixed(2)).toBe((await financeOf(id))['costToDate']);
    }
  });
});
