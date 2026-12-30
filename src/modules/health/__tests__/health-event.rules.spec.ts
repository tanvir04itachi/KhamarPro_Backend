import { assertCompletes, assertGoodsFit, needsRecord } from '../domain/health-event.rules';

describe('what may be given', () => {
  it.each([
    ['VACCINATION', 'VACCINE', true],
    ['VACCINATION', 'MEDICINE', false],
    ['TREATMENT', 'MEDICINE', true],
    ['PREVENTIVE', 'MEDICINE', true],
    ['TREATMENT', 'VACCINE', false],
    ['TREATMENT', 'FEED', false],
    ['PREVENTIVE', 'FUEL', false],
    ['PREVENTIVE', 'LITTER', false],
  ] as const)('%s with %s: %s', (type, category, fits) => {
    const check = () => assertGoodsFit(type, category, 'itemId');
    if (fits) expect(check).not.toThrow();
    else expect(check).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });
});

describe('which record completes a task', () => {
  it.each([
    ['VACCINATION', 'VACCINATION', true],
    ['VACCINATION', 'TREATMENT', false],
    ['TREATMENT', 'TREATMENT', true],
    ['TREATMENT', 'PREVENTIVE', true],
    ['TREATMENT', 'VACCINATION', false],
    ['SAMPLING', 'TREATMENT', false],
    ['CHECK', 'PREVENTIVE', false],
  ] as const)('%s by %s: %s', (kind, type, fits) => {
    const check = () => assertCompletes(kind, type, 'scheduleTaskId');
    if (fits) expect(check).not.toThrow();
    else expect(check).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });

  it('is asked for vaccinations and treatments only', () => {
    expect((['VACCINATION', 'TREATMENT', 'SAMPLING', 'CHECK'] as const).filter(needsRecord)).toEqual([
      'VACCINATION',
      'TREATMENT',
    ]);
  });
});
