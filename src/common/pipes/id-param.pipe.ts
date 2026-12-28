import { Injectable, type PipeTransform } from '@nestjs/common';

import { DomainError } from '../../shared/errors/domain-error';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A resource id in the path. Anything that is not a UUID cannot name a row, so it is 404 like an id
 * of another tenant (CodingStandards: 404, not 403, and nothing that tells the two apart).
 */
@Injectable()
export class IdParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !UUID.test(value)) throw new DomainError('NOT_FOUND');
    return value.toLowerCase();
  }
}
