import { shareableScopes } from '@khamarpro/shared';

import { consentStatus, isGranteeType } from '../domain/consent.rules';
import { type ConsentResponse } from '../dto/consent.dto';
import { type ConsentRow } from '../repositories/consents.repository';

export const consentView = (c: ConsentRow, now: Date): ConsentResponse => ({
  id: c.id,
  granteeTenantId: c.granteeTenantId,
  granteeName: c.granteeName,
  granteeType: c.granteeType,
  scopes: c.scopes,
  availableScopes: isGranteeType(c.granteeType) ? shareableScopes(c.granteeType) : c.scopes,
  farmIds: c.farmIds,
  status: consentStatus(c, now),
  method: c.method,
  grantedAt: c.grantedAt.toISOString(),
  expiresAt: c.expiresAt?.toISOString() ?? null,
  revokedAt: c.revokedAt?.toISOString() ?? null,
  version: c.version,
});
