import { DomainError } from '../../shared/errors/domain-error';

/**
 * The version a PATCH was made against (APIEndpoint §1.6): `If-Match: 3` (quotes allowed) or `version`
 * in the body. Neither, or two different ones, is a client error.
 */
export function expectedVersion(ifMatch: string | undefined, bodyVersion: number | undefined): number {
  let header: number | undefined;
  if (ifMatch !== undefined) {
    const match = /^(?:W\/)?"?(\d{1,9})"?$/.exec(ifMatch.trim());
    if (!match) throw new DomainError('VALIDATION_FAILED', [{ field: 'If-Match', issue: 'isVersion' }]);
    header = Number(match[1]);
  }
  const version = header ?? bodyVersion;
  if (version === undefined) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'version', issue: 'required' }]);
  }
  if (bodyVersion !== undefined && bodyVersion !== version) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'version', issue: 'ifMatchMismatch' }]);
  }
  return version;
}
