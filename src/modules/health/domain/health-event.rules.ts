import { type HealthEventType, type ItemCategory, type ScheduleItemType } from '@prisma/client';

import { DomainError } from '../../../shared/errors/domain-error';

export const GIVEN_TYPES = ['VACCINATION', 'TREATMENT', 'PREVENTIVE'] as const satisfies HealthEventType[];
export type GivenType = (typeof GIVEN_TYPES)[number];

/** What can be recorded so far; post-mortems and lab tests come later. */
export const RECORDED_TYPES = [...GIVEN_TYPES, 'DISEASE'] as const satisfies HealthEventType[];
export type RecordedType = (typeof RECORDED_TYPES)[number];

const NEVER_GIVEN: ReadonlySet<ItemCategory> = new Set(['FEED', 'FUEL', 'LITTER']);

/** A vaccination uses a vaccine; everything else uses anything but a vaccine, feed, fuel or litter. */
export function assertGoodsFit(type: RecordedType, category: ItemCategory, field: string): void {
  const fits =
    type === 'DISEASE'
      ? false
      : type === 'VACCINATION'
        ? category === 'VACCINE'
        : category !== 'VACCINE' && !NEVER_GIVEN.has(category);
  if (!fits) throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'otherCategory', category }]);
}

const DONE_BY: Readonly<Record<ScheduleItemType, readonly HealthEventType[]>> = {
  VACCINATION: ['VACCINATION'],
  TREATMENT: ['TREATMENT', 'PREVENTIVE'],
  SAMPLING: [],
  CHECK: [],
};

/** Whether a task of this kind is done by writing down what was given (FR-HLT-04). */
export const needsRecord = (kind: ScheduleItemType): boolean => DONE_BY[kind].length > 0;

export function assertCompletes(kind: ScheduleItemType, type: HealthEventType, field: string): void {
  if (!DONE_BY[kind].includes(type)) {
    throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'otherKind', kind, type }]);
  }
}
