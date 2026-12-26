import { isBdMobile, normalizeBdMobile } from './bd-mobile';

describe('normalizeBdMobile', () => {
  it.each([
    ['+8801712345678', '+8801712345678'],
    ['8801712345678', '+8801712345678'],
    ['01712345678', '+8801712345678'],
    ['01712-345678', '+8801712345678'],
    [' 019 1234 5678 ', '+8801912345678'],
    ['+8801312345678', '+8801312345678'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeBdMobile(input)).toBe(expected);
  });

  it.each(['+8801212345678', '+880171234567', '+88017123456789', '+14155550100', '1712345678', 'abc', ''])(
    'refuses %s',
    (input) => {
      expect(normalizeBdMobile(input)).toBeNull();
    },
  );

  it('isBdMobile only accepts the stored E.164 form', () => {
    expect(isBdMobile('+8801712345678')).toBe(true);
    expect(isBdMobile('01712345678')).toBe(false);
    expect(isBdMobile(8801712345678)).toBe(false);
  });
});
