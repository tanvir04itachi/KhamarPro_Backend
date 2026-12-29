import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { capabilitiesFor, type Role } from '@khamarpro/shared';
import { lastValueFrom, of } from 'rxjs';

import { toFarmAccess } from '../../modules/identity/services/access.service';
import { DomainError } from '../../shared/errors/domain-error';
import { RequestContextStorage } from '../context/context.storage';
import {
  canSeeFarm,
  NO_FARMS,
  type Principal,
  type RequestContext,
  type TenantMember,
} from '../context/request-context';
import { Capability } from '../decorators/capability.decorator';
import { FarmScope } from '../decorators/farm-scope.decorator';
import { Public } from '../decorators/public.decorator';
import { RequireTenant } from '../decorators/tenant.decorator';
import { FinanceField, stripFinanceFields } from '../finance/finance-field';
import { FarmScopeGuard } from '../guards/farm-scope.guard';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { TenantContextGuard } from '../guards/tenant-context.guard';
import { Envelope } from '../http/envelope';
import { ResponseEnvelopeInterceptor } from '../interceptors/response-envelope.interceptor';
import { TenantContextInterceptor } from '../interceptors/tenant-context.interceptor';
import { type AuthPort } from './auth.port';
import { type AuthedRequest } from './request';

const PRINCIPAL: Principal = {
  userId: '01a2b363-0000-7000-8000-000000000001',
  sessionId: '01a2b363-0000-7000-8000-000000000002',
  deviceId: '01a2b363-0000-7000-8000-00000000000d',
};
const TENANT = '01a2b363-0000-7000-8000-0000000000aa';
const FARM_A = '01a2b363-0000-7000-8000-0000000000fa';
const FARM_B = '01a2b363-0000-7000-8000-0000000000fb';
const UNIT_A1 = '01a2b363-0000-7000-8000-000000000a01';
const UNIT_A2 = '01a2b363-0000-7000-8000-000000000a02';
const UNIT_B1 = '01a2b363-0000-7000-8000-000000000b01';
const FARM_OF_UNIT: Readonly<Record<string, string>> = {
  [UNIT_A1]: FARM_A,
  [UNIT_A2]: FARM_A,
  [UNIT_B1]: FARM_B,
};
const BATCH_A1 = '01a2b363-0000-7000-8000-000000000ba1';
const BATCH_A2 = '01a2b363-0000-7000-8000-000000000ba2';
const BATCH_B1 = '01a2b363-0000-7000-8000-000000000bb1';
const PLACE_OF_BATCH: Readonly<Record<string, { farmId: string; unitId: string }>> = {
  [BATCH_A1]: { farmId: FARM_A, unitId: UNIT_A1 },
  [BATCH_A2]: { farmId: FARM_A, unitId: UNIT_A2 },
  [BATCH_B1]: { farmId: FARM_B, unitId: UNIT_B1 },
};

function ctxFor(role: Role, canViewFinance = false, farms: readonly string[] = []): RequestContext {
  return {
    ...PRINCIPAL,
    tenantId: TENANT,
    tenantType: 'FARM',
    role,
    capabilities: capabilitiesFor(role, { canViewFinance }),
    farmAccess: toFarmAccess(
      role,
      farms.map((farmId) => ({ farmId, unitId: null })),
    ),
    lang: 'bn',
  };
}

class Probe {
  @Public() open(): void {}
  closed(): void {}
  @RequireTenant() tenantOnly(): void {}
  @Capability('finance.view') money(): void {}
  @FarmScope({ param: 'farmId', kind: 'farm' }) farm(): void {}
  @FarmScope({ param: 'unitId', kind: 'unit' }) unit(): void {}
  @FarmScope({ param: 'batchId', kind: 'batch' }) batch(): void {}
}

function contextFor(handler: keyof Probe, req: Partial<AuthedRequest>): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => Probe.prototype[handler],
    getClass: () => Probe,
    switchToHttp: () => ({
      getRequest: () => Object.assign(req, { headers: req.headers ?? {}, params: req.params ?? {} }),
    }),
  } as unknown as ExecutionContext;
}

const reject = async (p: Promise<unknown> | (() => unknown), code: string, issue?: string) => {
  let error: unknown;
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  if (issue) expect((error as DomainError).details[0]?.issue).toBe(issue);
};

describe('JwtAuthGuard', () => {
  const port: AuthPort = {
    authenticate: (token) =>
      token === 'good' ? Promise.resolve(PRINCIPAL) : Promise.reject(new DomainError('TOKEN_EXPIRED')),
    membership: () => Promise.resolve(null),
    tenants: () => Promise.resolve({ members: [], ended: [] }),
  };
  const guard = new JwtAuthGuard(new Reflector(), port);

  it('lets @Public() routes through without a token', async () => {
    await expect(guard.canActivate(contextFor('open', {}))).resolves.toBe(true);
  });

  it('needs a Bearer token everywhere else', async () => {
    await reject(guard.canActivate(contextFor('closed', {})), 'UNAUTHENTICATED', 'required');
    await reject(
      guard.canActivate(contextFor('closed', { headers: { authorization: 'Basic abc' } })),
      'UNAUTHENTICATED',
    );
    await reject(
      guard.canActivate(contextFor('closed', { headers: { authorization: 'Bearer bad' } })),
      'TOKEN_EXPIRED',
    );
  });

  it('stores the principal and refuses another device id', async () => {
    const req: Partial<AuthedRequest> = { headers: { authorization: 'Bearer good' } };
    await expect(guard.canActivate(contextFor('closed', req))).resolves.toBe(true);
    expect(req.principal).toEqual(PRINCIPAL);
    await expect(
      guard.canActivate(
        contextFor('closed', {
          headers: { authorization: 'Bearer good', 'x-device-id': PRINCIPAL.deviceId.toUpperCase() },
        }),
      ),
    ).resolves.toBe(true);
    await reject(
      guard.canActivate(
        contextFor('closed', {
          headers: { authorization: 'Bearer good', 'x-device-id': '01a2b363-0000-7000-8000-0000000000ee' },
        }),
      ),
      'UNAUTHENTICATED',
      'deviceMismatch',
    );
  });
});

describe('TenantContextGuard', () => {
  const member: TenantMember = {
    tenantId: TENANT,
    tenantType: 'FARM',
    role: 'MANAGER',
    canViewFinance: true,
    farmAccess: { all: true },
  };
  const port: AuthPort = {
    authenticate: () => Promise.resolve(PRINCIPAL),
    membership: (_p, tenantId) => Promise.resolve(tenantId === TENANT ? member : null),
    tenants: () => Promise.resolve({ members: [member], ended: [] }),
  };
  const guard = new TenantContextGuard(new Reflector(), port);

  it('builds a tenant-less context when no X-Tenant-Id is sent', async () => {
    const req: Partial<AuthedRequest> = { principal: PRINCIPAL, headers: { 'accept-language': 'en' } };
    await guard.canActivate(contextFor('closed', req));
    expect(req.ctx).toMatchObject({ ...PRINCIPAL, tenantId: null, role: null, lang: 'en' });
    expect(req.ctx?.capabilities.size).toBe(0);
  });

  it('needs X-Tenant-Id on tenant routes, as a UUID', async () => {
    await reject(
      guard.canActivate(contextFor('tenantOnly', { principal: PRINCIPAL })),
      'VALIDATION_FAILED',
      'required',
    );
    await reject(
      guard.canActivate(contextFor('money', { principal: PRINCIPAL })),
      'VALIDATION_FAILED',
      'required',
    );
    await reject(
      guard.canActivate(contextFor('closed', { principal: PRINCIPAL, headers: { 'x-tenant-id': 'farm-1' } })),
      'VALIDATION_FAILED',
      'isUuid',
    );
  });

  it('refuses a tenant the caller is not an active member of', async () => {
    await reject(
      guard.canActivate(
        contextFor('closed', {
          principal: PRINCIPAL,
          headers: { 'x-tenant-id': '01a2b363-0000-7000-8000-0000000000bb' },
        }),
      ),
      'FORBIDDEN_ROLE',
      'notAMember',
    );
  });

  it('loads role, capabilities (with can_view_finance) and farm access', async () => {
    const req: Partial<AuthedRequest> = {
      principal: PRINCIPAL,
      headers: { 'x-tenant-id': TENANT.toUpperCase() },
    };
    await guard.canActivate(contextFor('money', req));
    expect(req.ctx).toMatchObject({
      tenantId: TENANT,
      tenantType: 'FARM',
      role: 'MANAGER',
      farmAccess: { all: true },
    });
    expect(req.ctx?.capabilities.has('finance.view')).toBe(true);
  });

  it('skips public routes', async () => {
    await expect(guard.canActivate(contextFor('open', {}))).resolves.toBe(true);
  });
});

describe('RolesGuard and FarmScopeGuard', () => {
  const roles = new RolesGuard(new Reflector());
  const farms = new FarmScopeGuard(
    new Reflector(),
    { farmOfUnit: (_ctx, unitId) => Promise.resolve(FARM_OF_UNIT[unitId.toLowerCase()] ?? null) },
    { placeOfBatch: (_ctx, batchId) => Promise.resolve(PLACE_OF_BATCH[batchId.toLowerCase()] ?? null) },
  );

  it('lets routes without @Capability through', () => {
    expect(roles.canActivate(contextFor('closed', { ctx: ctxFor('WORKER') }))).toBe(true);
  });

  it('gives a worker 403 on a finance route and an owner access (AC-12)', async () => {
    await reject(
      () => roles.canActivate(contextFor('money', { ctx: ctxFor('WORKER') })),
      'FORBIDDEN_ROLE',
      'capability',
    );
    await reject(() => roles.canActivate(contextFor('money', { ctx: ctxFor('MANAGER') })), 'FORBIDDEN_ROLE');
    expect(roles.canActivate(contextFor('money', { ctx: ctxFor('MANAGER', true) }))).toBe(true);
    expect(roles.canActivate(contextFor('money', { ctx: ctxFor('OWNER') }))).toBe(true);
  });

  it('answers 404 for a farm that is not assigned, and lets owners see every farm', async () => {
    const worker = ctxFor('WORKER', false, [FARM_A]);
    const farm = (ctx: RequestContext, params: Record<string, string>) =>
      farms.canActivate(contextFor('farm', { ctx, params }));
    await expect(farm(worker, { farmId: FARM_A.toUpperCase() })).resolves.toBe(true);
    await reject(farm(worker, { farmId: FARM_B }), 'NOT_FOUND');
    await reject(farm(worker, {}), 'NOT_FOUND');
    await reject(farm(ctxFor('OWNER'), { farmId: 'not-a-uuid' }), 'NOT_FOUND');
    await expect(farm(ctxFor('OWNER'), { farmId: FARM_B })).resolves.toBe(true);
    await expect(farms.canActivate(contextFor('closed', { ctx: worker }))).resolves.toBe(true);
  });

  it('answers 403 FORBIDDEN_FARM only for an unassigned unit of a farm the member sees (§3.5)', async () => {
    const unit = (ctx: RequestContext, unitId: string) =>
      farms.canActivate(contextFor('unit', { ctx, params: { unitId } }));
    const limited: RequestContext = {
      ...ctxFor('WORKER'),
      farmAccess: toFarmAccess('WORKER', [{ farmId: FARM_A, unitId: UNIT_A1 }]),
    };
    await expect(unit(limited, UNIT_A1.toUpperCase())).resolves.toBe(true);
    await reject(unit(limited, UNIT_A2), 'FORBIDDEN_FARM');
    await reject(unit(limited, UNIT_B1), 'NOT_FOUND');
    await reject(unit(limited, TENANT), 'NOT_FOUND'); // no such unit
    await reject(unit(limited, 'x'), 'NOT_FOUND');
    await expect(unit(ctxFor('WORKER', false, [FARM_A]), UNIT_A2)).resolves.toBe(true);
    await expect(unit(ctxFor('OWNER'), UNIT_B1)).resolves.toBe(true);
  });

  it('treats a batch as the unit it runs in (B14)', async () => {
    const batch = (ctx: RequestContext, batchId: string) =>
      farms.canActivate(contextFor('batch', { ctx, params: { batchId } }));
    const limited: RequestContext = {
      ...ctxFor('WORKER'),
      farmAccess: toFarmAccess('WORKER', [{ farmId: FARM_A, unitId: UNIT_A1 }]),
    };
    await expect(batch(limited, BATCH_A1)).resolves.toBe(true);
    await reject(batch(limited, BATCH_A2), 'FORBIDDEN_FARM');
    await reject(batch(limited, BATCH_B1), 'NOT_FOUND');
    await reject(batch(limited, UNIT_A1), 'NOT_FOUND'); // no such batch
    await expect(batch(ctxFor('OWNER'), BATCH_B1)).resolves.toBe(true);
  });
});

describe('farm access', () => {
  it('opens every farm for an owner, only listed farms for others', () => {
    expect(toFarmAccess('OWNER', [])).toEqual({ all: true });
    const manager = toFarmAccess('MANAGER', [
      { farmId: FARM_A, unitId: null },
      { farmId: FARM_B, unitId: 'U1' },
      { farmId: FARM_B, unitId: 'U2' },
    ]);
    expect(canSeeFarm(manager, FARM_A)).toBe(true);
    expect(canSeeFarm(manager, FARM_B)).toBe(true);
    expect(manager).toMatchObject({ all: false });
    if (!manager.all) {
      expect(manager.farms.get(FARM_A)).toBe('ALL');
      expect([...(manager.farms.get(FARM_B) as Set<string>)]).toEqual(['u1', 'u2']);
    }
    expect(canSeeFarm(toFarmAccess('WORKER', []), FARM_A)).toBe(false);
    expect(canSeeFarm(NO_FARMS, FARM_A)).toBe(false);
    // A whole-farm row wins over unit rows in either order.
    const mixed = toFarmAccess('VET', [
      { farmId: FARM_A, unitId: 'U1' },
      { farmId: FARM_A, unitId: null },
      { farmId: FARM_A, unitId: 'U2' },
    ]);
    expect(!mixed.all && mixed.farms.get(FARM_A)).toBe('ALL');
  });
});

class Line {
  @FinanceField() amount = '223400.00';
  qty = 3;
}
class BatchSummary {
  name = 'Batch 1';
  @FinanceField() profit = '1200.00';
  lines = [new Line()];
  constructor(readonly createdAt = new Date('2026-12-26T00:00:00Z')) {}
}
class ExtendedSummary extends BatchSummary {
  @FinanceField() costPerKg = '120.50';
}

describe('finance field stripping (SecurityAndAccessControl §3.4)', () => {
  it('removes marked fields at any depth and keeps the rest', () => {
    const out = stripFinanceFields({ items: [new BatchSummary()] });
    const item = out.items[0] as unknown as Record<string, unknown>;
    expect(item).not.toHaveProperty('profit');
    expect(item['name']).toBe('Batch 1');
    expect(item['createdAt']).toBeInstanceOf(Date);
    expect((item['lines'] as Record<string, unknown>[])[0]).toEqual({ qty: 3 });
    expect(JSON.parse(JSON.stringify(out))).toEqual({
      items: [{ name: 'Batch 1', lines: [{ qty: 3 }], createdAt: '2026-12-26T00:00:00.000Z' }],
    });
  });

  it('includes fields marked on a parent class and leaves the original intact', () => {
    const original = new ExtendedSummary();
    const out = stripFinanceFields(original) as unknown as Record<string, unknown>;
    expect(out).not.toHaveProperty('profit');
    expect(out).not.toHaveProperty('costPerKg');
    expect(original.profit).toBe('1200.00');
    expect(stripFinanceFields(null)).toBeNull();
    expect(stripFinanceFields('x')).toBe('x');
  });

  it('is applied by the envelope unless the request holds finance.view', async () => {
    const interceptor = new ResponseEnvelopeInterceptor();
    const run = (body: unknown, ctx?: RequestContext) =>
      lastValueFrom(
        interceptor.intercept(
          { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ ctx }) }) } as never,
          { handle: () => of(body) },
        ),
      );
    const worker = (await run(new Line(), ctxFor('WORKER'))) as { data: Record<string, unknown> };
    expect(worker.data).toEqual({ qty: 3 });
    const owner = (await run(new Line(), ctxFor('OWNER'))) as { data: Record<string, unknown> };
    expect(owner.data).toMatchObject({ amount: '223400.00', qty: 3 });
    const anonymous = (await run(new Envelope([new Line()]))) as { data: unknown[] };
    expect(anonymous.data).toEqual([{ qty: 3 }]);
  });
});

describe('TenantContextInterceptor', () => {
  it('runs the handler with the context in AsyncLocalStorage', async () => {
    const ctx = ctxFor('OWNER');
    const seen = await lastValueFrom(
      new TenantContextInterceptor().intercept(
        { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ ctx }) }) } as never,
        { handle: () => of(null).pipe((source) => source.pipe(() => of(RequestContextStorage.current()))) },
      ),
    );
    expect(seen).toBe(ctx);
    expect(RequestContextStorage.current()).toBeUndefined();
  });
});
