import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { omit, type Payload } from '../../sync';
import { CancelDto } from '../dto/payment.dto';

/** The only action of records that are never changed: `{ action: 'CANCEL', reason }`. */
export function cancelReasonOf(payload: Payload): string {
  if (payload['action'] !== 'CANCEL') {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
  }
  return validateDto(CancelDto, omit(payload, ['action'])).reason;
}
