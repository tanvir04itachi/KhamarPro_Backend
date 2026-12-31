import { JobRegistry } from '../../src/infrastructure/queue';
import { type Body, FARM, type Phone, SyncWorld, TODAY } from '../helpers/sync-world';

/** An invitation may name no farm. Such a member sees no farm, not every farm (AC-12). */
describe('A member without any farm', () => {
  let world: SyncWorld;
  let owner: Phone;
  const people: [string, Phone][] = [];

  beforeAll(async () => {
    world = await SyncWorld.start();
    owner = await world.signUp();
    const farmId = (await world.create(owner, '/farms', FARM)).id;
    const { id } = await world.batch(owner, farmId, { startDate: '2026-12-24' });
    await world
      .call(owner, 'post', `/batches/${id}/daily-records`, owner.tenantId)
      .send({ recordDate: TODAY, mortality: 12 })
      .expect(201);
    const { tenantId } = owner;
    await world.service(JobRegistry).run('alert-eval', { kind: 'BATCH', tenantId, batchId: id });
    for (const role of ['MANAGER', 'WORKER']) {
      const person = await world.signUp();
      await world.join(owner, person, role, []);
      people.push([role, person]);
    }
  }, 180_000);
  afterAll(() => world?.stop());

  const list = async (who: Phone, path: string): Promise<Body[]> =>
    (await world.call(who, 'get', path, owner.tenantId).expect(200)).body.data as Body[];

  it.each(['/farms', '/batches', '/alerts', '/schedule-tasks'])('%s is empty', async (path) => {
    expect((await list(owner, path)).length).toBeGreaterThan(0);
    for (const [, person] of people) expect(await list(person, path)).toEqual([]);
  });

  it('the phone gets nothing of a farm', async () => {
    const entities = async (who: Phone): Promise<string[]> => [
      ...new Set(
        (await world.pull(who, undefined, 500)).changes
          .filter((c) => c.row?.['farmId'] !== undefined || c.row?.['batchId'] !== undefined)
          .map((c) => c.entity),
      ),
    ];
    expect(await entities(owner)).toEqual(expect.arrayContaining(['unit', 'batch', 'daily_record', 'alert']));
    for (const [, person] of people) expect(await entities(person)).toEqual([]);
  });
});
