import { sameContent } from './create-once';

describe('sameContent', () => {
  it('ignores the key order, at any depth', () => {
    expect(sameContent({ a: 1, b: { c: 2, d: [3] } }, { b: { d: [3], c: 2 }, a: 1 })).toBe(true);
  });

  it.each([
    [{ at: new Date('2026-12-28T00:00:00Z') }, { at: new Date('2026-12-28T00:00:01Z') }],
    [{ at: new Date('2026-12-28T00:00:00Z') }, { at: null }],
    [{ a: '1' }, { a: 1 }],
    [{ a: [1, 2] }, { a: [2, 1] }],
  ])('sees the difference between %j and %j', (a, b) => {
    expect(sameContent(a, b)).toBe(false);
    expect(sameContent(a, { ...a })).toBe(true);
  });
});
