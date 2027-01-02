import { describe, expect, it } from 'vitest';

import { CAPABILITIES, Capability, capabilitiesFor, FINANCE_CAPABILITY, isCapability, Role } from '../src';

const caps = (role: Role, canViewFinance = false) => capabilitiesFor(role, { canViewFinance });

describe('capability matrix (SRS §3.2, SecurityAndAccessControl §3.2)', () => {
  it('names every capability once, as resource.action', () => {
    expect(new Set(CAPABILITIES).size).toBe(CAPABILITIES.length);
    for (const c of CAPABILITIES) {
      expect(c).toMatch(/^[a-z_]+\.[a-z_]+$/);
      expect(Capability[c]).toBe(c);
      expect(isCapability(c)).toBe(true);
    }
    expect(isCapability('finance.steal')).toBe(false);
    expect(isCapability(42)).toBe(false);
  });

  const DEALER_ONLY: readonly Capability[] = [
    'dealer_profile.manage',
    'dealer_link.manage',
    'dealer_ledger.record',
    'dealer_ledger.reverse',
  ];

  it('gives the owner everything of a farm (finance.view covers settlements)', () => {
    const owner = caps('OWNER');
    for (const c of CAPABILITIES) {
      expect([c, owner.has(c)]).toEqual([c, c !== 'finance.view_settlement' && !DEALER_ONLY.includes(c)]);
    }
  });

  it('gives dealers their own workspace and nothing of a farm', () => {
    const admin = caps('DEALER_ADMIN');
    const staff = caps('DEALER_STAFF');
    expect([...staff].sort()).toEqual([
      'dealer_account.view',
      'dealer_ledger.record',
      'dealer_link.manage',
      'dealer_link.view',
    ]);
    expect([...admin].filter((c) => !staff.has(c)).sort()).toEqual([
      'dealer_ledger.reverse',
      'dealer_profile.manage',
      'user.manage',
      'user.view',
    ]);
    // The farm disputes, the dealer answers.
    expect(admin.has('dealer_ledger.dispute')).toBe(false);
    expect(caps('ACCOUNTANT').has('dealer_ledger.dispute')).toBe(false);
  });

  it('shows a manager which dealers there are, not the account', () => {
    expect(caps('MANAGER', true).has('dealer_link.view')).toBe(true);
    expect(caps('MANAGER', true).has('dealer_account.view')).toBe(false);
    expect(caps('WORKER').has('dealer_link.view')).toBe(false);
  });

  it('never gives a worker money, users, billing or audit (AC-12)', () => {
    const worker = caps('WORKER', true);
    for (const c of [
      'finance.view',
      'finance.view_settlement',
      'sale.view',
      'sale.create',
      'payment.manage',
      'expense.view',
      'supplier.view',
      'user.view',
      'user.manage',
      'billing.view',
      'audit.view',
      'dealer_account.view',
    ] as const) {
      expect(worker.has(c)).toBe(false);
    }
    for (const c of ['daily.create', 'daily.update_today', 'stock.consume', 'health.administer'] as const) {
      expect(worker.has(c)).toBe(true);
    }
  });

  it('gives a manager finance only when the owner allows it', () => {
    expect(caps('MANAGER').has(FINANCE_CAPABILITY)).toBe(false);
    expect(caps('MANAGER', true).has(FINANCE_CAPABILITY)).toBe(true);
    // can_view_finance is a manager setting; it gives a worker nothing.
    expect(caps('WORKER', true).has(FINANCE_CAPABILITY)).toBe(false);
  });

  it('follows the matrix cells that differ between roles', () => {
    expect(caps('MANAGER').has('farm.delete')).toBe(false);
    expect(caps('OWNER').has('farm.create')).toBe(true);
    expect(caps('MANAGER').has('farm.create')).toBe(false);
    expect(caps('MANAGER').has('expense.delete')).toBe(false);
    expect(caps('ACCOUNTANT').has('expense.delete')).toBe(true);
    expect(caps('MANAGER').has('batch.adjust_closed')).toBe(false);
    expect(caps('OWNER').has('batch.correct_placement')).toBe(true);
    expect(caps('MANAGER').has('batch.correct_placement')).toBe(false);
    expect(caps('MANAGER').has('user.view')).toBe(true);
    expect(caps('MANAGER').has('user.manage')).toBe(false);
    expect(caps('VET').has('health.prescribe')).toBe(true);
    expect(caps('VET').has('health.administer')).toBe(false);
    expect(caps('ACCOUNTANT').has('disease.view')).toBe(false);
    expect(caps('ACCOUNTANT').has('billing.view')).toBe(true);
    expect(caps('ACCOUNTANT').has('billing.manage')).toBe(false);
    expect(caps('CONTRACT_OFFICER').has('finance.view')).toBe(false);
    expect(caps('CONTRACT_OFFICER').has('finance.view_settlement')).toBe(true);
    expect(caps('OWNER').has('sale.override_withdrawal')).toBe(true);
    expect(caps('MANAGER').has('sale.override_withdrawal')).toBe(false);
    expect(caps('MANAGER').has('sale.cancel')).toBe(false);
    expect(caps('ACCOUNTANT').has('sale.cancel')).toBe(true);
    expect(caps('MANAGER').has('payment.manage')).toBe(false);
    expect(caps('MANAGER', true).has('payment.manage')).toBe(true);
    expect(caps('MANAGER', true).has('payment.cancel')).toBe(false);
    expect(caps('ACCOUNTANT').has('payment.cancel')).toBe(true);
    for (const c of ['purchase.cancel', 'allocation_rule.manage'] as const) {
      expect(caps('OWNER').has(c)).toBe(true);
      expect(caps('MANAGER', true).has(c)).toBe(false);
      expect(caps('ACCOUNTANT').has(c)).toBe(false);
    }
    expect(caps('ACCOUNTANT').has('alert.view')).toBe(true);
    expect(caps('ACCOUNTANT').has('alert.handle')).toBe(false);
    expect(caps('WORKER').has('alert.handle')).toBe(true);
    expect(caps('WORKER').has('alert.resolve')).toBe(false);
    expect(caps('MANAGER').has('alert_threshold.view')).toBe(true);
    expect(caps('MANAGER').has('alert_threshold.manage')).toBe(false);
  });

  it('lets every role that may write a resource also read it', () => {
    const writesTo: Readonly<Record<string, string>> = {
      farm: 'farm.view',
      batch: 'batch.view',
      daily: 'daily.view',
      stock: 'stock.view',
      health: 'health.view',
      disease: 'disease.view',
      water: 'water.view',
      sample: 'sample.view',
      sale: 'sale.view',
      expense: 'expense.view',
      supplier: 'supplier.view',
      billing: 'billing.view',
      alert: 'alert.view',
      alert_threshold: 'alert_threshold.view',
    };
    for (const role of Object.values(Role)) {
      const held = caps(role, true);
      for (const c of held) {
        const view = writesTo[c.split('.')[0] ?? ''];
        if (view) expect(held.has(view as Capability), `${role} ${c}`).toBe(true);
      }
    }
  });

  it('gives roles without a module nothing yet', () => {
    for (const role of [
      'PROGRAMME_MANAGER',
      'FIELD_AGENT',
      'SUPPORT_AGENT',
      'SUPER_ADMIN',
      'CO_OWNER',
    ] as const) {
      expect(caps(role, true).size).toBe(0);
    }
  });
});
