import { Controller, Get, Module, Param } from '@nestjs/common';
import { type ConsentScope } from '@khamarpro/shared';

import { Ctx, type RequestContext, RequiresScope, toDbContext } from '../../src/common/auth';
import { TenantPrismaService } from '../../src/infrastructure/prisma';
import { ConsentRequestsService } from '../../src/modules/consents';
import { uuid7 } from '../../src/shared';
import { type Body, FARM, type Phone, SyncWorld } from '../helpers/sync-world';

/**
 * B32 end to end: a dealer asks, the owner chooses, changes and revokes (FR-DLR-02, BR-10, NFR-SEC-10,
 * AC-17). The routes of the dealer come with B33; until then this probe reads as they will.
 */
@Controller('probe/farmers/:farmerId')
class ProbeController {
  constructor(private readonly db: TenantPrismaService) {}

  @Get('batches')
  @RequiresScope('BATCH_STATUS', { tenantParam: 'farmerId' })
  batches(@Ctx() ctx: RequestContext): Promise<unknown> {
    return this.db.run(
      toDbContext(ctx),
      (tx) => tx.$queryRaw`
        SELECT id, code, population FROM consented_batch
         WHERE tenant_id = ${ctx.consent?.grantorTenantId}::uuid`,
    );
  }

  @Get('farms/:farmId/profit')
  @RequiresScope('PROFIT', { tenantParam: 'farmerId', farmParam: 'farmId' })
  profit(@Ctx() ctx: RequestContext, @Param('farmId') farmId: string): Body {
    return { farmId, scopes: ctx.consent?.scopes };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

const DEFAULTS: ConsentScope[] = ['BATCH_STATUS', 'MORTALITY', 'ALERTS'];

describe('Consents (B32) over HTTP', () => {
  let world: SyncWorld;
  let owner: Phone;
  let worker: Phone;
  let dealer: Phone;
  let farmId: string;
  let otherFarm: string;
  let batchId: string;

  const partner = async (type: 'DEALER' | 'PROGRAMME', role: 'DEALER_ADMIN' | 'PROGRAMME_MANAGER') => {
    const phone = await world.signUp();
    await world.admin.tenant.update({ where: { id: phone.tenantId }, data: { type } });
    await world.admin.membership.updateMany({ where: { tenantId: phone.tenantId }, data: { role } });
    return phone;
  };
  /** What the dealer module will do after it has found the farmer by mobile number. */
  const ask = (who: Phone, type: string, scopes: ConsentScope[] = DEFAULTS, message?: string) => {
    const ctx = { userId: who.userId, tenantId: who.tenantId, tenantType: type } as RequestContext;
    return world
      .service(TenantPrismaService)
      .run({ tenantId: who.tenantId, userId: who.userId, role: null }, (tx) =>
        world
          .service(ConsentRequestsService)
          .request(tx, ctx, { farmerTenantId: owner.tenantId, scopes, ...(message ? { message } : {}) }),
      );
  };
  const own = (method: 'get' | 'post' | 'patch', path: string, who = owner) =>
    world.call(who, method, path, owner.tenantId);
  const consents = async (): Promise<Body[]> =>
    (await own('get', '/consents').expect(200)).body.data as Body[];
  const probe = (path: string, who = dealer) =>
    world.call(who, 'get', `/probe/farmers/${owner.tenantId}/${path}`, who.tenantId);
  const issue = (res: { body: { error: { details: Body[] } } }): unknown => res.body.error.details[0]?.issue;
  const agree = async (scopes: ConsentScope[], who = dealer, type = 'DEALER'): Promise<Body> => {
    const { id } = await ask(who, type);
    return (await own('post', `/consent-requests/${id}/accept`).send({ scopes }).expect(200)).body
      .data as Body;
  };
  const endAll = async (): Promise<void> => {
    for (const c of await consents()) {
      if (c.status === 'ACTIVE') await own('post', `/consents/${String(c.id)}/revoke`).expect(200);
    }
  };

  beforeAll(async () => {
    world = await SyncWorld.start({}, [ProbeModule]);
    owner = await world.signUp();
    worker = await world.signUp();
    dealer = await partner('DEALER', 'DEALER_ADMIN');
    farmId = (await world.create(owner, '/farms', FARM)).id;
    otherFarm = (await world.create(owner, '/farms', { ...FARM, name: 'দ্বিতীয়' })).id;
    await world.join(owner, worker, 'WORKER', [farmId]);
    batchId = (await world.batch(owner, farmId)).id;
  }, 120_000);

  afterAll(async () => world?.stop());
  afterEach(endAll);

  it('shows the owner who asks for what, and nothing is shared before the answer', async () => {
    const { id } = await ask(dealer, 'DEALER', DEFAULTS, ' আমরা আপনার ফিড ডিলার ');
    const list = (await own('get', '/consent-requests').expect(200)).body.data;
    expect(list).toEqual([
      {
        id,
        requesterTenantId: dealer.tenantId,
        requesterName: expect.stringMatching(/^Tenant/),
        requesterType: 'DEALER',
        requestedScopes: [...DEFAULTS, 'LEDGER_SELF'],
        availableScopes: [...DEFAULTS, 'DAILY_RECORDS', 'HEALTH', 'PROFIT', 'LEDGER_SELF'],
        message: 'আমরা আপনার ফিড ডিলার',
        createdAt: world.clock.now().toISOString(),
      },
    ]);
    const before = await probe('batches').expect(403);
    expect(before.body.error.code).toBe('CONSENT_REQUIRED');
    await expect(ask(dealer, 'DEALER')).rejects.toMatchObject({ details: [{ issue: 'alreadyRequested' }] });

    await own('post', `/consent-requests/${id}/decline`).expect(204);
    expect((await own('get', '/consent-requests').expect(200)).body.data).toEqual([]);
    const late = await own('post', `/consent-requests/${id}/accept`).send({}).expect(400);
    expect(issue(late)).toBe('alreadyDecided');
    await probe('batches').expect(403);
  });

  it('shares what was asked when the owner just accepts, and reads the farm for the dealer', async () => {
    const { id } = await ask(dealer, 'DEALER');
    const consent = (await own('post', `/consent-requests/${id}/accept`).send({}).expect(200)).body.data;
    expect(consent).toMatchObject({
      granteeTenantId: dealer.tenantId,
      granteeType: 'DEALER',
      scopes: [...DEFAULTS, 'LEDGER_SELF'],
      farmIds: null,
      status: 'ACTIVE',
      method: 'ON_SCREEN',
      expiresAt: null,
      revokedAt: null,
      version: 1,
    });
    expect((await probe('batches').expect(200)).body.data).toMatchObject([{ id: batchId, population: 1000 }]);
    await expect(ask(dealer, 'DEALER')).rejects.toMatchObject({ details: [{ issue: 'alreadyShared' }] });
    // The consent opens the routes for partners, not the farm itself.
    await world.call(dealer, 'get', `/batches/${batchId}`, owner.tenantId).expect(403);
    await world.call(dealer, 'get', `/batches/${batchId}`, dealer.tenantId).expect(403);
  });

  it('lets the owner choose: less, more, some farms', async () => {
    const consent = await agree(['ALERTS']);
    expect(consent.scopes).toEqual(['ALERTS', 'LEDGER_SELF']);
    expect((await probe('batches').expect(403)).body.error.details).toEqual([
      { issue: 'scope', scope: 'BATCH_STATUS' },
    ]);
    const path = `/consents/${String(consent.id)}`;
    const patch = (body: Body, version: number) =>
      own('patch', path).set('If-Match', `"${version}"`).send(body);
    const more = (await patch({ scopes: ['PROFIT', 'BATCH_STATUS'], farmIds: [farmId] }, 1).expect(200)).body
      .data;
    expect(more).toMatchObject({
      scopes: ['BATCH_STATUS', 'PROFIT', 'LEDGER_SELF'],
      farmIds: [farmId],
      version: 2,
    });
    await probe(`farms/${farmId}/profit`).expect(200);
    await probe(`farms/${otherFarm}/profit`).expect(403);
    expect((await probe('batches').expect(200)).body.data).toHaveLength(1);

    expect((await patch({ farmIds: null }, 1).expect(409)).body.error.code).toBe('VERSION_CONFLICT');
    expect(
      (await patch({ scopes: [...(more.scopes as string[])].reverse() }, 2).expect(200)).body.data,
    ).toEqual(more);
    await patch({ farmIds: [otherFarm] }, 2).expect(200);
    expect((await probe('batches').expect(200)).body.data).toEqual([]);
    expect((await patch({ farmIds: null }, 3).expect(200)).body.data.farmIds).toBeNull();
    expect((await probe('batches').expect(200)).body.data).toHaveLength(1);
  });

  it.each([
    [{ scopes: ['RECORD_ON_BEHALF'] }, 'notShareable'],
    [{ scopes: ['SUPPORT_SCREENS'] }, 'notShareable'],
    [{ farmIds: [uuid7()] }, 'notFound'],
    [{ scopes: ['EVERYTHING'] }, 'isEnum'],
    [{ scopes: null }, 'isArray'],
    [{ farmIds: [] }, 'arrayMinSize'],
  ])('refuses %j', async (body, expected) => {
    const consent = await agree(['ALERTS']);
    const res = await own('patch', `/consents/${String(consent.id)}`)
      .send({ ...body, version: 1 })
      .expect(400);
    expect(JSON.stringify(res.body.error.details)).toContain(expected);
  });

  it('a programme shares nothing without a scope, and never the profit', async () => {
    const ngo = await partner('PROGRAMME', 'PROGRAMME_MANAGER');
    await expect(ask(ngo, 'PROGRAMME', ['PROFIT'])).rejects.toMatchObject({
      details: [{ field: 'requestedScopes', issue: 'notShareable', scopes: ['PROFIT'] }],
    });
    const { id } = await ask(ngo, 'PROGRAMME');
    const res = await own('post', `/consent-requests/${id}/accept`).send({ scopes: [] }).expect(400);
    expect(issue(res)).toBe('required');
    await own('post', `/consent-requests/${id}/accept`).send({}).expect(200);
    await probe('batches', ngo).expect(200);
    await expect(ask(owner, 'FARM')).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });

  it('AC-17: a revoked consent ends the access at once and empties the devices of the dealer', async () => {
    const consent = await agree(DEFAULTS);
    await probe('batches').expect(200);
    const { nextToken } = await world.pull(dealer);
    world.clock.advance(1000);
    const path = `/consents/${String(consent.id)}`;
    const ended = (await own('post', `${path}/revoke`).expect(200)).body.data;
    expect(ended).toMatchObject({ status: 'REVOKED', revokedAt: world.clock.now().toISOString() });
    expect((await probe('batches').expect(410)).body.error.code).toBe('CONSENT_REVOKED');

    const page = await world.pull(dealer, nextToken);
    expect(page.revokedScopes).toEqual([{ tenantId: owner.tenantId, reason: 'CONSENT_REVOKED' }]);
    expect((await world.pull(dealer, page.nextToken)).revokedScopes).toEqual([]);

    // Revoking again changes nothing, and what has ended cannot be edited.
    expect((await own('post', `${path}/revoke`).expect(200)).body.data).toEqual(ended);
    expect((await world.pull(dealer, page.nextToken)).revokedScopes).toEqual([]);
    const edit = await own('patch', path)
      .send({ scopes: ['ALERTS'], version: 2 })
      .expect(410);
    expect(edit.body.error.code).toBe('CONSENT_REVOKED');

    // The farm can share again later.
    await agree(['BATCH_STATUS']);
    await probe('batches').expect(200);
    expect((await consents()).filter((c) => c.status === 'ACTIVE')).toHaveLength(1);
  });

  it('only the owner sees and decides, and only for the own farm', async () => {
    const consent = await agree(DEFAULTS);
    const path = `/consents/${String(consent.id)}`;
    await own('get', '/consents', worker).expect(403);
    await own('get', '/consent-requests', worker).expect(403);
    await own('post', `${path}/revoke`, worker).expect(403);
    await world.call(dealer, 'post', `${path}/revoke`, dealer.tenantId).expect(403);
    const stranger = await world.signUp();
    await world.call(stranger, 'post', `${path}/revoke`, stranger.tenantId).expect(404);
    await world.call(stranger, 'patch', path, stranger.tenantId).send({ version: 1 }).expect(404);
    const { id } = await ask(await partner('DEALER', 'DEALER_ADMIN'), 'DEALER');
    const accept = `/consent-requests/${id}/accept`;
    await world.call(stranger, 'post', accept, stranger.tenantId).send({}).expect(404);
    expect((await world.call(stranger, 'get', '/consents', stranger.tenantId).expect(200)).body.data).toEqual(
      [],
    );
    // Another dealer gets the same answer for this farm and for one that does not exist.
    const nosy = await partner('DEALER', 'DEALER_ADMIN');
    const real = await probe('batches', nosy).expect(403);
    const none = await world
      .call(nosy, 'get', `/probe/farmers/${uuid7()}/batches`, nosy.tenantId)
      .expect(403);
    expect({ ...none.body.error, requestId: '' }).toEqual({ ...real.body.error, requestId: '' });
    await world.call(dealer, 'get', '/probe/farmers/x/batches', dealer.tenantId).expect(404);
  });

  it('answers two taps on accept once', async () => {
    const { id } = await ask(dealer, 'DEALER');
    const tap = () => own('post', `/consent-requests/${id}/accept`).send({});
    const both = await Promise.all([tap(), tap()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await consents()).filter((c) => c.status === 'ACTIVE')).toHaveLength(1);
  });

  it('syncs the consents to the phone of the owner only', async () => {
    const consent = await agree(DEFAULTS);
    const mine = (page: { changes: { entity: string; id: string; row?: Body }[] }): (Body | undefined)[] =>
      page.changes.filter((c) => c.entity === 'consent' && c.id === consent.id).map((c) => c.row);
    const first = await world.pull(owner);
    expect(mine(first)).toEqual([consent]);
    expect(mine(await world.pull(worker))).toEqual([]);
    expect(mine(await world.pull(dealer))).toEqual([]);
    await own('post', `/consents/${String(consent.id)}/revoke`).expect(200);
    expect(mine(await world.pull(owner, first.nextToken))).toMatchObject([{ status: 'REVOKED' }]);
  });
});
