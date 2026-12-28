import { AlertType, areaToSqm, isEnumValue, ScheduleItemType, toDecimal } from '@khamarpro/shared';

import alertRuleDefaults from '../../../prisma/seed/catalog/alert-rule-defaults.json';
import products from '../../../prisma/seed/catalog/products.json';
import broiler from '../../../prisma/seed/catalog/templates.broiler.json';
import sonali from '../../../prisma/seed/catalog/templates.sonali.json';
import unitConversions from '../../../prisma/seed/catalog/unit-conversions.json';

/** The seed files are data that the database cannot check fully: content rules of the placeholders. */
describe('catalog seed data (B13)', () => {
  it.each([
    ['broiler', broiler],
    ['sonali', sonali],
  ])('marks the %s template as an unreviewed draft', (_name, { version }) => {
    expect(version.status).toBe('DRAFT');
    expect(version.source).toMatch(/^PLACEHOLDER, not expert-reviewed/);
  });

  it.each([
    ['broiler', broiler],
    ['sonali', sonali],
  ])('has a well-formed %s schedule', (_name, { version }) => {
    expect(version.schedule.length).toBeGreaterThan(0);
    for (const item of version.schedule) {
      expect(isEnumValue(ScheduleItemType, item.type)).toBe(true);
      if (item.toDay !== null) expect(item.toDay).toBeGreaterThanOrEqual(item.fromDay);
      expect(item.nameBn).toMatch(/[\u0980-\u09ff]/);
    }
    const codes = version.schedule.map((i) => i.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('has a broiler curve that rises by day and feed phases without gaps', () => {
    const { curves, feed_phases: phases } = broiler.version;
    for (const [i, point] of curves.entries()) {
      const before = curves[i - 1];
      if (!before) continue;
      expect(point.day).toBeGreaterThan(before.day);
      expect(toDecimal(point.weightG).greaterThan(before.weightG)).toBe(true);
    }
    expect(phases.map((p) => p.fromDay)).toEqual([
      0,
      ...phases.slice(0, -1).map((p) => (p.toDay ?? NaN) + 1),
    ]);
    expect(phases.at(-1)?.toDay).toBeNull();
  });

  it('claims no withdrawal period for any product (FR-HLT-18)', () => {
    expect(products.filter((p) => p.withdrawal_days !== null)).toEqual([]);
  });

  it('converts areas exactly like areaToSqm', () => {
    const factor = (from: string): string => unitConversions.find((u) => u.from_unit === from)?.factor ?? '0';
    expect(areaToSqm('1', 'DECIMAL').toFixed()).toBe(factor('DECIMAL'));
    expect(areaToSqm('1', 'SQFT').toFixed()).toBe(factor('SQFT'));
    expect(areaToSqm('1', 'HECTARE').toFixed()).toBe(factor('HECTARE'));
    expect(areaToSqm('1', 'BIGHA').toFixed()).toBe(
      toDecimal(factor('BIGHA')).times(factor('DECIMAL')).toFixed(),
    );
  });

  it('has a default for every alert type', () => {
    expect([...new Set(alertRuleDefaults.map((a) => a.type))].sort()).toEqual(
      Object.values(AlertType).sort(),
    );
  });
});
