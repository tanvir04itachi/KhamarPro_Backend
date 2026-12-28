import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { type FarmDirectoryService } from '../../farms';

/** 400 `farmIds notFound` when a farm is unknown, deleted or another tenant's (all look the same). */
export async function assertFarmsExist(
  directory: FarmDirectoryService,
  tx: TxClient,
  tenantId: string,
  farmIds: readonly string[],
): Promise<void> {
  const live = await directory.liveFarmIds(tx, tenantId, farmIds);
  const missing = farmIds.filter((id) => !live.has(id));
  if (missing.length > 0) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'farmIds', issue: 'notFound', ids: missing }]);
  }
}
