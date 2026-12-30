import { type OfficeKind, type SpeciesGroup } from '@prisma/client';

import { DomainError } from '../../../shared/errors/domain-error';

interface KnownSymptom {
  readonly id: string;
  readonly notifiable: boolean;
}

/**
 * Whether the record may point to a disease that has to be reported (FR-HLT-17): one of the symptoms does
 * so in the catalog, or the farmer says so. It is a suspicion, never a diagnosis. `known` are the symptoms
 * of the species of the batch.
 */
export function isNotifiable(
  symptomIds: readonly string[],
  known: readonly KnownSymptom[],
  saidSo: boolean,
): boolean {
  const byId = new Map(known.map((s) => [s.id, s]));
  const wrong = symptomIds.filter((id) => !byId.has(id));
  if (wrong.length > 0) {
    throw new DomainError('VALIDATION_FAILED', [
      { field: 'symptomIds', issue: 'notFound', symptomIds: wrong },
    ]);
  }
  return saidSo || symptomIds.some((id) => byId.get(id)?.notifiable);
}

/** The office of the upazila that is told about a disease of these animals. */
export const officeKindOf = (group: SpeciesGroup): OfficeKind =>
  group === 'FISH' ? 'FISHERIES' : 'LIVESTOCK';
