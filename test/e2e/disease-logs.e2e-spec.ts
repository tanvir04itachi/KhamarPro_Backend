import { uuid7 } from '../../src/shared';
import { type Body, FARM, op, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

type Saved = Body & { id: string };

const symptom = (n: number): string => `0193d000-0005-7000-8000-00000000000${n}`;
const [GREEN, SNEEZING, LETHARGY] = [symptom(1), symptom(2), symptom(4)];
const TILAPIA = 'TILAPIA';

/** B25 diseases and symptoms (APIEndpoint §14; FR-HLT-09, FR-HLT-17, M-58). */
describe('Disease and symptom logs (B25) over HTTP and sync', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let vet: Phone;
  let accountant: Phone;
  let stranger: Phone;
  let farmId: string;

  const seen = (over: Body = {}): Body => ({ type: 'DISEASE', eventDate: TODAY, ...over });
  const log = (batchId: string, body: Body, who = worker) =>
    world.call(who, 'post', `/batches/${batchId}/health-events`, owner.tenantId).send(body);
  const logged = async (batchId: string, body: Body, who = worker): Promise<Saved> =>
    (await log(batchId, body, who).expect(201)).body.data as Saved;
  const get = (path: string, who = owner, tenantId = owner.tenantId) =>
    world.call(who, 'get', path, tenantId);
  const read = async <T = Body>(path: string, who = owner): Promise<T> =>
    (await get(path, who).expect(200)).body.data as T;
  const upload = (who: Phone, id: string, purpose = 'SYMPTOM') =>
    world.call(who, 'post', '/media/uploads', owner.tenantId).send({
      id,
      mimeType: 'image/jpeg',
      sizeBytes: 1000,
      sha256: 'a'.repeat(64),
      purpose,
    });
  const issueOf = (res: { body: Body }): unknown => (res.body['error'] as { details: Body[] }).details[0];
  const newBatch = async (): Promise<string> => (await world.batch(owner, farmId)).id;

  beforeAll(async () => {
    world = await SyncWorld.start();
    [owner, worker, vet] = [await world.signUp(), await world.signUp(), await world.signUp()];
    [accountant, stranger] = [await world.signUp(), await world.signUp()];
    farmId = (await world.create(owner, '/farms', FARM)).id;
    await world.join(owner, worker, 'WORKER', [farmId]);
    await world.join(owner, vet, 'VET', [farmId]);
    await world.join(owner, accountant, 'ACCOUNTANT', [farmId]);
  }, 180_000);

  afterAll(() => world?.stop());

  it('keeps symptoms, severity, photos and a note (FR-HLT-09)', async () => {
    const id = await newBatch();
    const [sent, later] = [uuid7(), uuid7()];
    await upload(worker, sent).expect(201);
    const body = seen({
      id: uuid7(),
      symptomIds: [LETHARGY, SNEEZING],
      severity: 'MODERATE',
      photoMediaIds: [sent, later],
      notes: 'সকাল থেকে ঝিমাচ্ছে',
    });
    const res = await log(id, body).expect(201);
    expect(res.body.warnings ?? []).toEqual([]);
    const saved = res.body.data as Saved;
    expect(saved).toMatchObject({
      id: body['id'],
      batchId: id,
      type: 'DISEASE',
      symptomIds: [SNEEZING, LETHARGY],
      severity: 'MODERATE',
      notes: 'সকাল থেকে ঝিমাচ্ছে',
      productName: null,
      administeredBy: worker.userId,
      withdrawalVerified: null,
      notifiableSuspected: false,
      notifiable: null,
      expired: false,
    });
    expect(saved['photos']).toEqual(
      [sent, later].sort().map((mediaId) => ({ mediaId, status: 'UPLOADING' })),
    );
    expect(await logged(id, { ...body, symptomIds: [SNEEZING, LETHARGY] })).toEqual(saved);
    await log(id, { ...body, symptomIds: [SNEEZING] }).expect(409);
    expect(await read<Body[]>(`/batches/${id}/health-events?type=DISEASE`, vet)).toMatchObject([
      { id: saved.id },
    ]);
    // A disease has no withdrawal period.
    expect(await read(`/batches/${id}/withdrawal-status`)).toMatchObject({ products: [], verified: true });
  });

  it('tells whom to contact when it may have to be reported (FR-HLT-17)', async () => {
    const id = await newBatch();
    const res = await log(id, seen({ symptomIds: [GREEN] })).expect(201);
    expect(res.body.warnings).toMatchObject([{ code: 'NOTIFIABLE_SUSPECTED' }]);
    const office = { kind: 'LIVESTOCK', district: 'গাজীপুর', upazila: 'শ্রীপুর' };
    expect(res.body.data).toMatchObject({
      notifiableSuspected: true,
      notifiable: {
        office: { ...office, phone: null, address: null },
        incidentPdfUrl: `/health-events/${(res.body.data as Saved).id}/incident.html`,
      },
    });
    const contact = { phone: '+8801700000000', address: 'উপজেলা পরিষদ' };
    await world.admin.governmentOffice.createMany({
      data: [
        { id: uuid7(), ...office, kind: 'LIVESTOCK', ...contact },
        { id: uuid7(), ...office, kind: 'FISHERIES', phone: '+8801711111111' },
      ],
    });
    const path = `/health-events/${(res.body.data as Saved).id}`;
    expect(await read(path)).toMatchObject({ notifiable: { office: { ...office, ...contact } } });

    // The farmer may suspect it without such a symptom; sending the record again stays safe.
    const said = seen({ id: uuid7(), notes: 'বার্ড ফ্লু মনে হচ্ছে', notifiableSuspected: true });
    const first = await logged(id, said, vet);
    expect(first).toMatchObject({ notifiable: { office: contact } });
    expect(await logged(id, said, vet)).toEqual(first);
    const quiet = await logged(id, seen({ symptomIds: [SNEEZING] }));
    const list = await read<Body[]>(`/batches/${id}/health-events`);
    expect(list.map((e) => [e['id'], e['notifiable'] !== null])).toEqual(
      expect.arrayContaining([
        [first.id, true],
        [quiet.id, false],
      ]),
    );

    await world
      .call(owner, 'post', `/health-events/${first.id}/cancel`, owner.tenantId)
      .send({ reason: 'ভুল' })
      .expect(200);
    expect(await read(`/health-events/${first.id}`)).toMatchObject({
      notifiableSuspected: true,
      notifiable: null,
    });
  });

  it('refuses what does not fit together', async () => {
    const id = await newBatch();
    const issue = async (over: Body) => issueOf(await log(id, seen(over)).expect(400));
    expect(await issue({})).toMatchObject({ field: 'symptomIds', issue: 'required' });
    expect(await issue({ notes: '  ' })).toMatchObject({ field: 'symptomIds', issue: 'required' });
    expect(await issue({ symptomIds: [uuid7()] })).toMatchObject({ field: 'symptomIds', issue: 'notFound' });
    for (const [field, value] of Object.entries({
      productName: 'x',
      itemId: uuid7(),
      durationDays: 0,
      route: 'SPRAY',
      administeredBy: worker.userId,
    })) {
      expect(await issue({ notes: 'x', [field]: value })).toMatchObject({ field, issue: 'notForDisease' });
    }
    for (const [field, value] of Object.entries({
      symptomIds: [GREEN],
      photoMediaIds: [uuid7()],
      severity: 'MILD',
      notifiableSuspected: true,
    })) {
      const res = await log(id, seen({ type: 'TREATMENT', productName: 'x', [field]: value })).expect(400);
      expect(issueOf(res)).toMatchObject({ field, issue: 'onlyForDisease' });
    }
    const task = (await read<Saved[]>(`/batches/${id}/schedule`))[0]?.id;
    expect(await issue({ notes: 'x', scheduleTaskId: task })).toMatchObject({ issue: 'otherKind' });
    await log(id, seen({ notes: 'x', severity: 'BAD' })).expect(400);
    await log(id, seen({ symptomIds: [GREEN, GREEN] })).expect(400);
    expect(await read(`/batches/${id}/health-events`)).toEqual([]);
  });

  it('knows only the symptoms of the species, and sends fish to the fisheries office', async () => {
    const species = await world.admin.species.findFirstOrThrow({ where: { code: TILAPIA } });
    const pond = await world.create(owner, `/farms/${farmId}/units`, {
      name: 'পুকুর',
      type: 'POND',
      capacity: 5000,
      area: { value: '20', unit: 'DECIMAL' },
    });
    const { id } = await world.create(owner, '/batches', {
      farmId,
      unitId: pond.id,
      speciesId: species.id,
      startDate: '2026-12-10',
      initialQty: 1000,
      unitCost: '4',
    });
    expect(issueOf(await log(id, seen({ symptomIds: [GREEN] })).expect(400))).toMatchObject({
      issue: 'notFound',
    });
    const body = seen({ notes: 'মাছ ভেসে উঠছে', notifiableSuspected: true });
    expect(await logged(id, body)).toMatchObject({ notifiable: { office: { kind: 'FISHERIES' } } });
  });

  it('is written by farm roles and vets, and hidden from the accountant', async () => {
    const id = await newBatch();
    const disease = await logged(id, seen({ notes: 'x' }), vet);
    const given = { type: 'TREATMENT', eventDate: TODAY, productName: 'ওষুধ' };
    const treatment = await logged(id, given);
    await log(id, given, vet).expect(403);
    await log(id, given, accountant).expect(403);
    await log(id, seen({ notes: 'x' }), accountant).expect(403);
    await log(id, seen({ notes: 'x' }), stranger).expect(403);
    await get(`/health-events/${disease.id}`, accountant).expect(403);
    await get(`/batches/${id}/health-events?type=DISEASE`, accountant).expect(403);
    expect(await read<Body[]>(`/batches/${id}/health-events`, accountant)).toMatchObject([
      { id: treatment.id },
    ]);
    expect(await read<Body[]>(`/batches/${id}/health-events`, vet)).toHaveLength(2);
  });

  it('opens photos to those who see diseases, and only the own ones can be named', async () => {
    const id = await newBatch();
    const [mine, death] = [uuid7(), uuid7()];
    await upload(worker, mine).expect(201);
    await upload(worker, death, 'MORTALITY').expect(201);
    await upload(accountant, uuid7()).expect(403);
    await get(`/media/${mine}`, vet).expect(404);
    const naming = (mediaId: string, who: Phone) => log(id, seen({ photoMediaIds: [mediaId] }), who);
    expect(issueOf(await naming(mine, vet).expect(400))).toMatchObject({ field: 'photoMediaIds' });
    expect(issueOf(await naming(death, worker).expect(400))).toMatchObject({ field: 'photoMediaIds' });
    await naming(mine, worker).expect(201);
    await get(`/media/${mine}`, accountant).expect(403);
    // It has not arrived in full, which only someone with access gets to know.
    expect((await get(`/media/${mine}`, vet)).status).not.toBe(403);
    await get(`/media/${mine}`, stranger, stranger.tenantId).expect(404);
  });

  it('goes up from a phone with the contact, and down to those who may see it', async () => {
    const id = await newBatch();
    const start = { worker: await world.pull(worker), accountant: await world.pull(accountant) };
    const insert = (over: Body) =>
      op(owner.tenantId, 'health_event', 'INSERT', uuid7(), { batchId: id, ...seen(over) });
    const record = insert({ symptomIds: [GREEN], severity: 'SEVERE' });
    const result = await world.one(vet, record);
    expect(result).toMatchObject({
      status: 'APPLIED',
      warnings: [{ code: 'NOTIFIABLE_SUSPECTED' }],
      serverRow: { notifiable: { office: { upazila: 'শ্রীপুর' } } },
    });
    expect(await world.one(vet, record)).toMatchObject({ status: 'DUPLICATE' });
    expect(await world.one(accountant, insert({ notes: 'x' }))).toMatchObject({
      error: { code: 'FORBIDDEN_ROLE' },
    });
    const rowFor = async (who: Phone, token: string) =>
      (await world.pull(who, token)).changes.find((c) => c.id === record['id'])?.row;
    expect(await rowFor(worker, start.worker.nextToken)).toMatchObject({
      type: 'DISEASE',
      symptomIds: [GREEN],
      severity: 'SEVERE',
      notifiableSuspected: true,
      photos: [],
    });
    expect(await rowFor(accountant, start.accountant.nextToken)).toBeUndefined();
  });
});
