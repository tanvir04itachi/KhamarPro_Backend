import { Formatter } from './format';

describe('Formatter (LocalizationGuide §3, §4)', () => {
  const [bn, en] = [new Formatter('bn'), new Formatter('en')];

  it('writes numbers, money, weight, dates and phone numbers in both languages', () => {
    expect(bn.money('223400')).toBe('৳\u2009২,২৩,৪০০.০০');
    expect(en.money('-1700.5')).toBe('\u2212৳\u20091,700.50');
    expect(bn.kg('960')).toBe('৯৬০.০০০ কেজি');
    expect(en.number('25.722', 2)).toBe('25.72');
    expect(bn.date('2026-12-28')).toBe('২৮ ডিসে ২০২৬');
    expect(en.date('2027-01-01')).toBe('1 Jan 2027');
    expect(bn.mobile('+8801712345678')).toBe('০১৭১২-৩৪৫৬৭৮');
    expect(en.mobile('+8801712345678')).toBe('01712-345678');
  });

  it.each([
    ['2026-12-27T19:05:00Z', 'রাত ১:০৫', '1:05 AM'],
    ['2026-12-27T22:00:00Z', 'ভোর ৪:০০', '4:00 AM'],
    ['2026-12-28T00:30:00Z', 'সকাল ৬:৩০', '6:30 AM'],
    ['2026-12-28T06:00:00Z', 'দুপুর ১২:০০', '12:00 PM'],
    ['2026-12-28T09:00:00Z', 'বিকাল ৩:০০', '3:00 PM'],
    ['2026-12-28T12:00:00Z', 'সন্ধ্যা ৬:০০', '6:00 PM'],
    ['2026-12-28T18:00:00Z', 'রাত ১২:০০', '12:00 AM'],
  ])('names the time of day in Dhaka: %s', (at, inBangla, inEnglish) => {
    expect(bn.time(new Date(at))).toBe(inBangla);
    expect(en.time(new Date(at))).toBe(inEnglish);
  });
});
