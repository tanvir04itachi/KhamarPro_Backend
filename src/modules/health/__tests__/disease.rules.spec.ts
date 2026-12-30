import { isNotifiable, officeKindOf } from '../domain/disease.rules';

const KNOWN = [
  { id: 'green', notifiable: true },
  { id: 'sneeze', notifiable: false },
];

describe('suspected notifiable disease (FR-HLT-17)', () => {
  it.each<[string[], boolean, boolean]>([
    [[], false, false],
    [['sneeze'], false, false],
    [['sneeze', 'green'], false, true],
    [['sneeze'], true, true],
    [[], true, true],
  ])('%j, said by the farmer: %s -> %s', (ids, saidSo, expected) => {
    expect(isNotifiable(ids, KNOWN, saidSo)).toBe(expected);
  });

  it('refuses a symptom the species does not have', () => {
    expect(() => isNotifiable(['green', 'gills'], KNOWN, true)).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: [{ field: 'symptomIds', issue: 'notFound', symptomIds: ['gills'] }],
      }),
    );
  });

  it('is told to the office for these animals', () => {
    expect([officeKindOf('POULTRY'), officeKindOf('FISH')]).toEqual(['LIVESTOCK', 'FISHERIES']);
  });
});
