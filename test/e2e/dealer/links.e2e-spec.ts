import { uuid7 } from '../../../src/shared';
import { runJobs } from '../../helpers/jobs';
import { type Body, FARM, NOW, type Phone, SyncWorld } from '../../helpers/sync-world';

type Saved = Body & { id: string; version: number };
const DAY = 24 * 60 * 60 * 1000;

/** B33: the shop, its staff and its farmers (APIEndpoint §22; FR-DLR-01, -02, UC-08, AC-17; D-01, D-02, D-04). */
describe('Dealer workspace (B33): shop and farmers', () => {
  let world: SyncWorld;
  let dealer: Phone;
  let owner: Phone;
  let farmId: string;
  let batchId: string;

  const as = (who: Phone, method: 'get' | 'post' | 'patch', path: string) =>
    world.call(who, method, path, who.tenantId);
  const read = async (who: Phone, path: string): Promise<Body> =>
    (await as(who, 'get', path).expect(200)).body.data as Body;
  const errorOf = (res: { body: Body }): Body => {
    const { code, details } = res.body['error'] as { code: string; details: Body[] };
    return { code, ...details[0] };
  };
  const invite = (mobile: string, over: Body = {}, who = dealer) =>
    as(who, 'post', '/dealer/links').send({ mobile, farmerName: 'সালমা বেগম', ...over });
  const invited = async (mobile: string, over: Body = {}, who = dealer): Promise<Saved> =>
    (await invite(mobile, over, who).expect(201)).body.data as Saved;
  const requests = async (who = owner): Promise<Saved[]> =>
    (await read(who, '/consent-requests')) as unknown as Saved[];
  const answer = async (outcome: 'accept' | 'decline', who = owner): Promise<Body> => {
    const [request] = await requests(who);
    return (await as(who, 'post', `/consent-requests/${request?.id}/${outcome}`).send({})).body.data as Body;
  };
  const linkOf = async (id: string, who = dealer): Promise<Body> =>
    ((await read(who, '/dealer/links')) as unknown as Saved[]).find((l) => l.id === id) ?? {};
  /** As if it was asked a day earlier: logins do not last that long. */
  const dayAgo = (who = dealer) =>
    world.admin.dealerLink.updateMany({
      where: { dealerTenantId: who.tenantId },
      data: { smsSentAt: new Date(new Date(NOW).getTime() - DAY) },
    });

  beforeAll(async () => {
    world = await SyncWorld.start();
    dealer = await world.signUp('DEALER');
    owner = await world.signUp();
    farmId = (await world.create(owner, '/farms', FARM)).id;
    batchId = (await world.batch(owner, farmId)).id;
  }, 120_000);

  afterAll(() => world?.stop());

  describe('the shop', () => {
    it('starts with the name of the sign-up and is edited against a version', async () => {
      expect(await read(dealer, '/dealer/profile')).toEqual({
        shopName: expect.stringMatching(/^Tenant/),
        district: null,
        upazila: null,
        location: null,
        products: [],
        brands: [],
        tradeLicenceNo: null,
        version: 0,
      });
      const shop = {
        shopName: 'আল-আমিন ফিড হাউস',
        district: 'গাজীপুর',
        upazila: 'শ্রীপুর',
        location: { lat: '24.201', lng: '90.478' },
        products: ['FEED', 'DOC'],
        brands: ['কাজী ফিড'],
        tradeLicenceNo: 'TL-1',
      };
      const patch = (body: Body) => as(dealer, 'patch', '/dealer/profile').send(body);
      const saved = (await patch({ ...shop, version: 0 }).expect(200)).body.data as Body;
      expect(saved).toEqual({ ...shop, location: { lat: '24.201000', lng: '90.478000' }, version: 1 });
      expect(errorOf(await patch({ brands: [], version: 0 }).expect(409))).toMatchObject({
        code: 'VERSION_CONFLICT',
        current: 1,
      });
      // The same again changes nothing.
      expect((await patch({ ...shop, version: 1 }).expect(200)).body.data).toEqual(saved);
      const less = (await patch({ location: null, tradeLicenceNo: null, version: 1 }).expect(200)).body.data;
      expect(less).toEqual({ ...saved, location: null, tradeLicenceNo: null, version: 2 });
      expect(await read(dealer, '/dealer/profile')).toEqual(less);
    });

    it.each([
      { shopName: ' ' },
      { shopName: null },
      { products: ['CARS'] },
      { location: { lat: '91', lng: '90' } },
      { location: { lat: '24' } },
    ])('refuses %j', async (body) => {
      await as(dealer, 'patch', '/dealer/profile')
        .send({ ...body, version: 2 })
        .expect(400);
    });

    it('takes staff on, who do not run the shop', async () => {
      const staff = await world.signUp();
      const member = (await as(dealer, 'post', '/dealer/staff').send({ mobile: staff.mobile }).expect(201))
        .body.data;
      expect(member).toMatchObject({ role: 'DEALER_STAFF', status: 'INVITED' });
      const token =
        /\/invite\/(inv_[A-Za-z0-9_-]+)/.exec(world.sms.lastTo(staff.mobile)?.text ?? '')?.[1] ?? '';
      await world.call(staff, 'post', `/invitations/${token}/accept`).expect(200);
      expect(await read(dealer, '/dealer/staff')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: 'DEALER_ADMIN' }),
          expect.objectContaining({ role: 'DEALER_STAFF', status: 'ACTIVE' }),
        ]),
      );
      const call = (method: 'get' | 'post', path: string) => world.call(staff, method, path, dealer.tenantId);
      await call('get', '/dealer/links').expect(200);
      await call('get', '/dealer/profile').expect(403);
      await call('get', '/dealer/staff').expect(403);
      await call('post', `/dealer/ledger/${uuid7()}/reverse`).send({ reason: 'x' }).expect(403);
    });

    it('gives a shop no farm roles and a farm no dealer staff', async () => {
      const send = (who: Phone, role: string) =>
        as(who, 'post', '/users/invitations').send({ mobile: '+8801911999999', role, farmIds: [] });
      expect(errorOf(await send(dealer, 'WORKER').expect(400))).toMatchObject({ field: 'role' });
      expect(errorOf(await send(owner, 'DEALER_STAFF').expect(400))).toMatchObject({ field: 'role' });
    });

    it('is closed to a farm', async () => {
      for (const path of ['profile', 'staff', 'links', `ledger?linkId=${uuid7()}`]) {
        await as(owner, 'get', `/dealer/${path}`).expect(403);
      }
    });
  });

  describe('a farmer with a farm', () => {
    let link: Saved;

    it('is asked by SMS and with a consent request', async () => {
      link = await invited(owner.mobile, { farmerName: ' সালমা বেগম ' });
      expect(link).toEqual({
        id: link.id,
        farmerName: 'সালমা বেগম',
        mobile: owner.mobile,
        status: 'PENDING',
        registered: true,
        scopes: [],
        balance: '0.00',
        owedBy: 'NONE',
        invitedAt: new Date(NOW).toISOString(),
        smsSentAt: new Date(NOW).toISOString(),
        linkedAt: null,
        version: 1,
      });
      const sms = world.sms.lastTo(owner.mobile)?.text ?? '';
      expect(sms).toContain('আল-আমিন ফিড হাউস');
      expect(sms).toContain('/settings/sharing');
      expect(await requests()).toMatchObject([
        {
          requesterName: 'আল-আমিন ফিড হাউস',
          requestedScopes: ['BATCH_STATUS', 'MORTALITY', 'ALERTS', 'LEDGER_SELF'],
        },
      ]);
      expect(errorOf(await invite(owner.mobile).expect(400))).toMatchObject({
        issue: 'alreadyInvited',
        linkId: link.id,
      });
    });

    it('shares nothing before the answer', async () => {
      for (const path of ['farmer', 'batches']) {
        const res = await as(dealer, 'get', `/dealer/links/${link.id}/${path}`).expect(403);
        expect(errorOf(res).code).toBe('CONSENT_REQUIRED');
      }
      expect(await read(owner, '/dealer-accounts')).toMatchObject([
        { linkId: link.id, dealerName: 'আল-আমিন ফিড হাউস', status: 'PENDING', balance: '0.00' },
      ]);
    });

    it('can say no, and is asked again on the same link a day later', async () => {
      await answer('decline');
      expect(await linkOf(link.id)).toMatchObject({ status: 'DECLINED', linkedAt: null });
      expect(errorOf(await invite(owner.mobile).expect(429))).toMatchObject({ issue: 'oncePerDay' });
      await dayAgo();
      expect(await invited(owner.mobile)).toMatchObject({ id: link.id, status: 'PENDING' });
      expect(await requests()).toHaveLength(1);
    });

    it('agrees, and the dealer sees what is shared', async () => {
      await answer('accept');
      expect(await linkOf(link.id)).toMatchObject({
        status: 'ACTIVE',
        linkedAt: new Date(NOW).toISOString(),
        scopes: ['BATCH_STATUS', 'MORTALITY', 'ALERTS', 'LEDGER_SELF'],
      });
      expect(errorOf(await invite(owner.mobile).expect(400))).toMatchObject({ issue: 'alreadyLinked' });
      expect(await read(dealer, `/dealer/links/${link.id}/farmer`)).toMatchObject({
        linkId: link.id,
        farmerName: 'সালমা বেগম',
        businessName: expect.stringMatching(/^Tenant/),
        mobile: owner.mobile,
        balance: '0.00',
        alerts: expect.any(Array),
      });
      expect(await read(dealer, `/dealer/links/${link.id}/batches`)).toEqual([
        {
          id: batchId,
          code: expect.any(String),
          name: null,
          farmId,
          farmName: FARM['name'],
          unitName: 'শেড',
          speciesId: expect.any(String),
          status: 'ACTIVE',
          startDate: '2026-12-10',
          ageDays: 18,
          stage: expect.anything(),
          initialQty: 1000,
          population: 1000,
          deaths: 0,
          mortalityPct: '0.00',
        },
      ]);
    });

    it('takes back a part, and the dealer sees the rest', async () => {
      const [consent] = (await read(owner, '/consents')) as unknown as Saved[];
      const patch = (scopes: string[], version: number) =>
        as(owner, 'patch', `/consents/${consent?.id}`).send({ scopes, version }).expect(200);
      await patch(['BATCH_STATUS'], 1);
      expect(await read(dealer, `/dealer/links/${link.id}/batches`)).toMatchObject([
        { id: batchId, deaths: null, mortalityPct: null },
      ]);
      expect(await read(dealer, `/dealer/links/${link.id}/farmer`)).toMatchObject({ alerts: null });
      await patch(['ALERTS'], 2);
      await as(dealer, 'get', `/dealer/links/${link.id}/batches`).expect(403);
    });

    it('stops sharing: 410 on every route for its data, and it can be asked again at once (AC-17)', async () => {
      const consents = (await read(owner, '/consents')) as unknown as (Saved & { status: string })[];
      const active = consents.find((c) => c.status === 'ACTIVE');
      await as(owner, 'post', `/consents/${active?.id}/revoke`).expect(200);
      for (const path of ['farmer', 'batches']) {
        const res = await as(dealer, 'get', `/dealer/links/${link.id}/${path}`).expect(410);
        expect(errorOf(res).code).toBe('CONSENT_REVOKED');
      }
      expect(await linkOf(link.id)).toMatchObject({ status: 'REVOKED', scopes: [] });
      // The account stays with both.
      await as(dealer, 'get', `/dealer/ledger?linkId=${link.id}`).expect(200);
      await as(owner, 'get', `/dealer-accounts/${link.id}/ledger`).expect(200);

      expect(await invited(owner.mobile)).toMatchObject({ id: link.id, status: 'PENDING' });
      await answer('accept');
      expect(await linkOf(link.id)).toMatchObject({
        status: 'ACTIVE',
        linkedAt: new Date(NOW).toISOString(),
      });
    });

    it('is not seen by another dealer', async () => {
      const other = await world.signUp('DEALER');
      expect(await read(other, '/dealer/links')).toEqual([]);
      for (const path of ['farmer', 'batches']) {
        await as(other, 'get', `/dealer/links/${link.id}/${path}`).expect(404);
      }
      await as(other, 'post', `/dealer/links/${link.id}/resend`).expect(404);
      await as(other, 'get', `/dealer/ledger?linkId=${link.id}`).expect(404);
    });
  });

  describe('a number without a farm', () => {
    it('gets the SMS, and the request as soon as it signs up', async () => {
      const shop = await world.signUp('DEALER');
      const mobile = world.nextMobile;
      const link = await invited(mobile, {}, shop);
      expect(link).toMatchObject({ status: 'PENDING', registered: false });
      expect(world.sms.lastTo(mobile)?.text).toContain('/login');
      await as(shop, 'get', `/dealer/links/${link.id}/farmer`).expect(403);

      const newcomer = await world.signUp();
      expect(newcomer.mobile).toBe(mobile);
      expect(await requests(newcomer)).toEqual([]);
      expect(await runJobs(world, 'dealer-invites')).toBeGreaterThan(0);
      expect(await requests(newcomer)).toHaveLength(1);
      expect(await linkOf(link.id, shop)).toMatchObject({ status: 'PENDING', registered: true });
      // A job that runs again asks nothing twice.
      await world.admin.jobOutbox.deleteMany({ where: { queue: 'dealer-invites' } });
      await answer('accept', newcomer);
      expect(await linkOf(link.id, shop)).toMatchObject({ status: 'ACTIVE' });
    });

    it('gets the SMS again after a day, and the request if it has a farm by now', async () => {
      const shop = await world.signUp('DEALER');
      const mobile = world.nextMobile;
      const link = await invited(mobile, {}, shop);
      const resend = () => as(shop, 'post', `/dealer/links/${link.id}/resend`);
      expect(errorOf(await resend().expect(429))).toMatchObject({ issue: 'oncePerDay' });
      const newcomer = await world.signUp();
      await dayAgo(shop);
      const sent = world.sms.messages().length;
      expect((await resend().expect(200)).body.data).toMatchObject({ id: link.id, registered: true });
      expect(world.sms.messages()).toHaveLength(sent + 1);
      expect(await requests(newcomer)).toHaveLength(1);
      await runJobs(world, 'dealer-invites');
      expect(await requests(newcomer)).toHaveLength(1);
      await answer('accept', newcomer);
      await dayAgo(shop);
      expect(errorOf(await resend().expect(400))).toMatchObject({ issue: 'notPending' });
    });
  });

  it('refuses its own number, wrong numbers and scopes that cannot be shared', async () => {
    expect(errorOf(await invite(dealer.mobile).expect(400))).toMatchObject({ issue: 'self' });
    await invite('12345').expect(400);
    await invite('+8801911000001', { farmerName: ' ' }).expect(400);
    await invite('+8801911000001', { requestedScopes: ['RECORD_ON_BEHALF'] }).expect(400);
  });

  it('sends at most 20 invitations a day, and lists them page by page', async () => {
    const shop = await world.signUp('DEALER');
    for (let i = 0; i < 20; i += 1) await invited(`+88019110001${String(i).padStart(2, '0')}`, {}, shop);
    expect(errorOf(await invite('+8801911000199', {}, shop).expect(429))).toMatchObject({
      issue: 'invitationsPerDay',
      limit: 20,
    });
    const seen: string[] = [];
    let cursor = '';
    do {
      const { body } = await as(shop, 'get', `/dealer/links?limit=8&status=PENDING${cursor}`).expect(200);
      seen.push(...(body.data as Saved[]).map((l) => l.id));
      cursor = body.meta.nextCursor ? `&cursor=${String(body.meta.nextCursor)}` : '';
    } while (cursor);
    expect(new Set(seen).size).toBe(20);
    expect(seen).toHaveLength(20);
    expect(await read(shop, '/dealer/links?status=ACTIVE')).toEqual([]);
    await dayAgo(shop);
    await invited('+8801911000199', {}, shop);
  });
});
