import { type ConsentScope } from '../enums/domain';

/** Partner tenants a farm can share with. Vets have access grants; support access is its own step. */
export type GranteeType = 'DEALER' | 'PROGRAMME' | 'CONTRACT_COMPANY';

const FARM_RECORDS = [
  'BATCH_STATUS',
  'MORTALITY',
  'ALERTS',
  'DAILY_RECORDS',
  'HEALTH',
] as const satisfies readonly ConsentScope[];

/**
 * What an owner can share with each kind of partner (APIEndpoint §5, SecurityAndAccessControl §3.3): only
 * a dealer can be shown the profit of a batch, and only field agents write for the farmer.
 */
const SCOPES: Readonly<Record<GranteeType, readonly ConsentScope[]>> = Object.freeze({
  DEALER: [...FARM_RECORDS, 'PROFIT', 'LEDGER_SELF'],
  PROGRAMME: [...FARM_RECORDS, 'RECORD_ON_BEHALF'],
  CONTRACT_COMPANY: FARM_RECORDS,
});

/** Scopes a partner has whatever the owner chooses: a dealer always sees the account they share. */
const ALWAYS: Readonly<Partial<Record<GranteeType, readonly ConsentScope[]>>> = Object.freeze({
  DEALER: ['LEDGER_SELF'],
});

export const shareableScopes = (grantee: GranteeType): readonly ConsentScope[] => SCOPES[grantee];

/** The chosen scopes as they are stored: each once, in a fixed order, with those that are always on. */
export function consentScopes(grantee: GranteeType, chosen: readonly ConsentScope[]): ConsentScope[] {
  const wanted = new Set([...chosen, ...(ALWAYS[grantee] ?? [])]);
  return SCOPES[grantee].filter((s) => wanted.has(s));
}
