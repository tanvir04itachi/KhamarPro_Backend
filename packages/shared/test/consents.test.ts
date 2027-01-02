import { describe, expect, it } from 'vitest';

import { consentScopes, shareableScopes } from '../src';

describe('consent scopes (APIEndpoint §5, BR-10)', () => {
  it('offers the profit to dealers only and writing to programmes only', () => {
    expect(shareableScopes('DEALER')).toContain('PROFIT');
    expect(shareableScopes('DEALER')).not.toContain('RECORD_ON_BEHALF');
    expect(shareableScopes('PROGRAMME')).toContain('RECORD_ON_BEHALF');
    expect(shareableScopes('PROGRAMME')).not.toContain('PROFIT');
    expect(shareableScopes('CONTRACT_COMPANY')).not.toContain('PROFIT');
    for (const g of ['DEALER', 'PROGRAMME', 'CONTRACT_COMPANY'] as const) {
      expect(shareableScopes(g)).not.toContain('SUPPORT_SCREENS');
    }
  });

  it('keeps each scope once, in one order, and the shared account of a dealer always', () => {
    expect(consentScopes('DEALER', ['ALERTS', 'BATCH_STATUS', 'ALERTS'])).toEqual([
      'BATCH_STATUS',
      'ALERTS',
      'LEDGER_SELF',
    ]);
    expect(consentScopes('DEALER', [])).toEqual(['LEDGER_SELF']);
    expect(consentScopes('PROGRAMME', [])).toEqual([]);
  });
});
