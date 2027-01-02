import { generateKeyPairSync } from 'node:crypto';

import { type DynamicModule, type Type } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { seedCatalog } from '../../prisma/seed/catalog';
import { type FakePushAdapter, PUSH_PORT } from '../../src/integrations/push';
import { type FakeSmsAdapter, SMS_PORT } from '../../src/integrations/sms';
import { DATA_OWNERSHIP_VERSION } from '../../src/modules/identity';
import { CLOCK, FixedClock, uuid7 } from '../../src/shared';
import { createTestApp } from './app';
import { startTestDatabase, type TestDatabase } from './test-database';

export type Body = Record<string, unknown>;

export interface Phone {
  readonly userId: string;
  readonly mobile: string;
  readonly tenantId: string;
  readonly deviceId: string;
  readonly token: string;
}

export interface OpResult extends Body {
  readonly opId: string | null;
  readonly status: string;
  readonly serverVersion?: number | null;
  readonly serverRow?: Body;
  readonly error?: { code: string; details: Body[] };
  readonly warnings?: { code: string }[];
}

export interface Change {
  readonly entity: string;
  readonly id: string;
  readonly op: string;
  readonly version: number;
  readonly seq: number;
  readonly row?: Body;
}

export interface Page {
  readonly changes: Change[];
  readonly nextToken: string;
  readonly hasMore: boolean;
  readonly fullResync: boolean;
  readonly revokedScopes: Body[];
}

export const BROILER = '0193d000-0001-7000-8000-000000000001';
export const CAUSE = '0193d000-0006-7000-8000-000000000001';
/** 01:00 in Dhaka, still the 27th in UTC. */
export const NOW = '2026-12-27T19:00:00Z';
export const TODAY = '2026-12-28';
export const FARM: Body = { name: 'মদিনা পোল্ট্রি', type: 'MIXED', district: 'গাজীপুর', upazila: 'শ্রীপুর' };

/** The app on a real database, with accounts that act like phones. */
export class SyncWorld {
  readonly clock = new FixedClock(NOW);
  admin!: PrismaClient;
  private app!: NestExpressApplication;
  private db!: TestDatabase;
  private seq = 0;

  static async start(
    env: Readonly<Record<string, string>> = {},
    imports: ReadonlyArray<Type | DynamicModule> = [],
  ): Promise<SyncWorld> {
    const world = new SyncWorld();
    world.db = await startTestDatabase();
    world.admin = new PrismaClient({ datasourceUrl: world.db.adminUrl });
    await seedCatalog(world.admin);
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = (k: string | Buffer): string => k.toString().replace(/\n/g, '\\n');
    ({ app: world.app } = await createTestApp({
      env: {
        DATABASE_URL: world.db.appUrl,
        JWT_PRIVATE_KEY: pem(keys.privateKey.export({ type: 'pkcs8', format: 'pem' })),
        JWT_PUBLIC_KEY: pem(keys.publicKey.export({ type: 'spki', format: 'pem' })),
        JWT_KID: 'test',
        TRUST_PROXY: 'true',
        ...env,
      },
      overrides: [{ provide: CLOCK, useValue: world.clock }],
      imports,
    }));
    return world;
  }

  /** A request without a login. */
  post(path: string): request.Test {
    return request(this.app.getHttpServer()).post(`/api/v1${path}`);
  }

  /** A provider of the app, for work that no request starts. */
  service<T>(token: Type<T>): T {
    return this.app.get(token, { strict: false });
  }

  async stop(): Promise<void> {
    await this.app?.close();
    await this.admin?.$disconnect();
    await this.db?.stop();
  }

  call(
    who: Phone,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    tenant?: string,
  ): request.Test {
    const req = request(this.app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${who.token}`);
    return tenant ? req.set('X-Tenant-Id', tenant) : req;
  }

  /** The number of the next one to sign up. */
  get nextMobile(): string {
    return `+8801818${String(this.seq + 1).padStart(6, '0')}`;
  }

  async signUp(tenantType: 'FARM' | 'DEALER' = 'FARM'): Promise<Phone> {
    const mobile = this.nextMobile;
    this.seq += 1;
    const n = this.seq;
    const post = (path: string, body: Body) =>
      request(this.app.getHttpServer())
        .post(`/api/v1/auth/${path}`)
        .set('X-Forwarded-For', `10.18.0.${n}`)
        .send(body);
    const otp = await post('otp/request', { mobile, purpose: 'SIGNUP' }).expect(200);
    const code = /KhamarPro code: (\d{6})/.exec(this.smsTo(mobile))?.[1] ?? '';
    const deviceId = uuid7();
    const verified = await post('otp/verify', {
      otpRequestId: otp.body.data.otpRequestId,
      code,
      deviceId,
    }).expect(200);
    const res = await post('signup', {
      signupToken: verified.body.data.signupToken,
      name: `User ${n}`,
      language: 'bn',
      numerals: 'BN',
      tenantType,
      tenantName: `Tenant ${n}`,
      acceptedDataOwnershipVersion: DATA_OWNERSHIP_VERSION,
    }).expect(201);
    const d = res.body.data;
    return { userId: d.user.id, mobile, tenantId: d.tenants[0].id, deviceId, token: d.accessToken };
  }

  async join(
    owner: Phone,
    who: Phone,
    role: string,
    farmIds: string[],
    unitIds: string[] = [],
  ): Promise<void> {
    await this.call(owner, 'post', '/users/invitations', owner.tenantId)
      .send({ mobile: who.mobile, role, farmIds, unitIds })
      .expect(201);
    const token = /\/invite\/(inv_[A-Za-z0-9_-]+)/.exec(this.smsTo(who.mobile))?.[1] ?? '';
    await this.call(who, 'post', `/invitations/${token}/accept`).expect(200);
  }

  async create(who: Phone, path: string, body: Body): Promise<Body & { id: string; version: number }> {
    return (await this.call(who, 'post', path, who.tenantId).send(body).expect(201)).body.data as Body & {
      id: string;
      version: number;
    };
  }

  /** A shed with a batch of 1000 birds placed 18 days ago. */
  async batch(owner: Phone, farmId: string, body: Body = {}): Promise<{ id: string; unitId: string }> {
    const area = { value: '1200', unit: 'SQFT' };
    const unit = await this.create(owner, `/farms/${farmId}/units`, {
      name: 'শেড',
      type: 'SHED',
      capacity: 1200,
      area,
    });
    const batch = await this.create(owner, '/batches', {
      farmId,
      unitId: unit.id,
      speciesId: BROILER,
      startDate: '2026-12-10',
      initialQty: 1000,
      unitCost: '40',
      ...body,
    });
    return { id: batch.id, unitId: unit.id };
  }

  pushRequest(who: Phone, ops: unknown[], over: Body = {}): request.Test {
    const clientTime = this.clock.now().toISOString();
    return this.call(who, 'post', '/sync/push').send({
      deviceId: who.deviceId,
      protocolVersion: 1,
      clientTime,
      ops,
      ...over,
    });
  }

  async push(who: Phone, ops: unknown[]): Promise<OpResult[]> {
    return (await this.pushRequest(who, ops).expect(200)).body.data.results as OpResult[];
  }

  async one(who: Phone, op: Body): Promise<OpResult> {
    const [result] = await this.push(who, [op]);
    if (!result) throw new Error('no result');
    return result;
  }

  async pull(who: Phone, since?: string, limit?: number): Promise<Page> {
    const query = new URLSearchParams({
      ...(since ? { since } : {}),
      ...(limit ? { limit: String(limit) } : {}),
    });
    return (await this.call(who, 'get', `/sync/pull?${query.toString()}`).expect(200)).body.data as Page;
  }

  /** The outside world: nothing really leaves. */
  get sms(): FakeSmsAdapter {
    return this.app.get(SMS_PORT);
  }

  get pushes(): FakePushAdapter {
    return this.app.get(PUSH_PORT);
  }

  private smsTo(mobile: string): string {
    return this.sms.lastTo(mobile)?.text ?? '';
  }
}

/** An outbox op of an entity in the tenant of `owner`. */
export const op = (
  tenantId: string,
  entity: string,
  type: string,
  id: string,
  payload: Body = {},
  over: Body = {},
): Body & { opId: string } => ({
  opId: uuid7(),
  entity,
  op: type,
  id,
  tenantId,
  baseVersion: null,
  payload,
  ...over,
});
