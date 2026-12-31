import { type AlertSeverity, AlertType } from '@prisma/client';
import { smsSize } from '@khamarpro/shared';

import { LocalDate } from '../../../shared/money';
import { type Notice, type Reader, smsText, textOf } from '../domain/templates';

const TODAY = '2026-12-28';
const BN: Reader = { language: 'bn', numerals: 'BN', today: LocalDate.parse(TODAY) };
const EN: Reader = { ...BN, language: 'en' };
const vaccine = (dueDate: string) => ({ nameBn: 'গামবোরো টিকা', nameEn: 'Gumboro vaccination', dueDate });
const notice = (
  type: AlertType,
  severity: AlertSeverity,
  figures: Notice['figures'],
  over: Partial<Notice> = {},
): Notice => ({
  type,
  severity,
  figures,
  farm: 'মদিনা পোল্ট্রি',
  unit: 'শেড ১',
  batch: 'BR-2612-01',
  reason: 'RAISED',
  ...over,
});
const spike = (date = TODAY): Notice =>
  notice('MORTALITY_SPIKE', 'CRITICAL', { date, mortality: 12, pct: '1.20' });

describe('the texts (LocalizationGuide §8, SRS Appendix E)', () => {
  it.each([
    [
      spike(),
      'শেড ১: আজ ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।',
      'মদিনা পোল্ট্রি শেড ১: 12 deaths today (1.20%). Check the batch and call your vet.',
    ],
    [
      spike('2026-12-26'),
      'শেড ১: ২৬ ডিসে ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।',
      'মদিনা পোল্ট্রি শেড ১: 12 deaths 26 Dec (1.20%). Check the batch and call your vet.',
    ],
    [
      notice('NOTIFIABLE_DISEASE', 'CRITICAL', { date: TODAY }),
      'শেড ১: গুরুতর রোগের সন্দেহ। এখনই ডাক্তার ডাকুন।',
      'মদিনা পোল্ট্রি শেড ১: a notifiable disease is suspected. Call your vet now.',
    ],
    [
      notice('WITHDRAWAL_CONFLICT', 'CRITICAL', { date: TODAY, blockedUntil: '2026-12-31', products: [] }),
      'শেড ১: ওষুধ বিরতি ৩১ ডিসে পর্যন্ত। এর আগে বিক্রি করবেন না।',
      'মদিনা পোল্ট্রি শেড ১: medicine withdrawal period until 31 Dec. Do not sell before it is over.',
    ],
    [
      notice('FEED_DEVIATION', 'WARNING', { date: '2026-12-27', feedKg: '60.000', targetKg: '94.286' }),
      'শেড ১: গতকাল খাবার ৬০ কেজি, লক্ষ্য ৯৪ কেজি। দেখুন।',
      'মদিনা পোল্ট্রি শেড ১: feed yesterday 60 kg, target 94 kg. Please check.',
    ],
    [
      notice('FCR_DRIFT', 'WARNING', { fcr: '1.80', targetFcr: '1.50' }),
      'শেড ১: এফসিআর ১.৮০, লক্ষ্য ১.৫০। অ্যাপে দেখুন।',
      'মদিনা পোল্ট্রি শেড ১: FCR 1.80, target 1.50. Please check in the app.',
    ],
    [
      notice('WEIGHT_LAG', 'WARNING', { belowPct: '16.7' }),
      'শেড ১: গড় ওজন লক্ষ্যের চেয়ে ১৬.৭% কম। অ্যাপে দেখুন।',
      'মদিনা পোল্ট্রি শেড ১: average weight 16.7% below target. Please check in the app.',
    ],
    [
      notice('MISSING_ENTRY', 'WARNING', { date: TODAY }),
      'BR-2612-01: আজকের হিসাব দেওয়া হয়নি। দয়া করে লিখুন।',
      'No record for BR-2612-01 today. Please add the data.',
    ],
    [
      notice('MISSING_ENTRY', 'WARNING', { date: '2026-12-27' }),
      'BR-2612-01: গতকাল হিসাব দেওয়া হয়নি। দয়া করে লিখুন।',
      'No record for BR-2612-01 yesterday. Please add the data.',
    ],
    [
      notice('VACCINATION_DUE', 'INFO', { tasks: [vaccine('2026-12-29')] }),
      'মদিনা পোল্ট্রি: BR-2612-01 এ গামবোরো টিকা আগামীকাল। অ্যাপে চিহ্ন দিন।',
      'মদিনা পোল্ট্রি batch BR-2612-01: Gumboro vaccination due tomorrow. Please mark done in the app.',
    ],
    [
      notice('VACCINATION_OVERDUE', 'WARNING', { tasks: [vaccine('2026-12-25'), vaccine('2026-12-26')] }),
      'মদিনা পোল্ট্রি: BR-2612-01 এ গামবোরো টিকা +১ বাকি (২৫ ডিসে)। অ্যাপে চিহ্ন দিন।',
      'মদিনা পোল্ট্রি batch BR-2612-01: Gumboro vaccination +1 was due 25 Dec. Please mark done in the app.',
    ],
    [
      notice('SAMPLING_DUE', 'INFO', { tasks: [vaccine(TODAY)] }),
      'BR-2612-01: ওজন মাপার দিন আজ। মেপে অ্যাপে লিখুন।',
      'BR-2612-01: weighing due today. Please weigh and record it in the app.',
    ],
    [
      notice('LOW_STOCK', 'WARNING', { daysRemaining: '1.9' }, { unit: null, batch: null }),
      'মদিনা পোল্ট্রি: ফিড আর প্রায় ২ দিন চলবে। অর্ডার দিন।',
      'Feed stock at মদিনা পোল্ট্রি will last about 2 days. Please reorder.',
    ],
    [
      notice('EXPIRY', 'WARNING', { count: 3 }, { unit: null, batch: null }),
      'মদিনা পোল্ট্রি: ৩টি পণ্যের মেয়াদ শেষের পথে। মজুদ দেখুন।',
      'মদিনা পোল্ট্রি: 3 stock items expire soon. Please check the stock.',
    ],
    [
      { ...spike(), reason: 'ESCALATED' as const },
      'মদিনা পোল্ট্রি শেড ১: মৃত্যুহার বৃদ্ধি। কেউ সাড়া দেয়নি। এখনই অ্যাপ দেখুন।',
      'মদিনা পোল্ট্রি শেড ১: High mortality. Nobody has reacted yet. Open the app now.',
    ],
  ])('$type $reason', (n, bn, en) => {
    expect(textOf(n, BN).body).toBe(bn);
    expect(textOf(n, EN).body).toBe(en);
  });

  it('uses the digits the reader chose, and Latin ones in English', () => {
    expect(textOf(spike(), { ...BN, numerals: 'LATN' }).body).toContain('12টি মারা গেছে (1.20%)');
    expect(textOf(spike(), EN).body).toContain('12 deaths');
  });

  it.each(Object.values(AlertType))('%s has a text in both languages, also without its figures', (type) => {
    for (const reader of [BN, EN]) {
      const { title, body } = textOf(notice(type, 'INFO', {}), reader);
      expect(title).not.toBe('');
      expect(body).not.toMatch(/undefined|null|NaN/);
    }
  });
});

describe('as an SMS', () => {
  it('says who it is from, and that it is urgent', () => {
    expect(smsText(spike(), BN)).toBe('সতর্ক! শেড ১: আজ ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।');
    const en = { ...spike(), farm: 'Madina Poultry', unit: 'Shed 1' };
    expect(smsText(en, EN)).toBe(
      'KhamarPro ALERT: Madina Poultry Shed 1: 12 deaths today (1.20%). Check the batch and call your vet.',
    );
    expect(smsSize(smsText(en, EN)).segments).toBe(1);
    expect(smsText({ ...en, severity: 'WARNING' }, EN)).toMatch(/^KhamarPro: /);
  });

  it('the most urgent one fits into one part, however long the names', () => {
    const long = 'উত্তর পাশের বড় ব্রয়লার শেড নম্বর বারো';
    const text = smsText({ ...spike(), farm: long, unit: long, batch: long }, BN);
    expect(smsSize(text)).toMatchObject({ encoding: 'UCS_2', segments: 1 });
    expect(text).toMatch(/^সতর্ক! উত্তর পাশের: আজ/);
  });

  it.each([
    notice('NOTIFIABLE_DISEASE', 'CRITICAL', {}),
    notice('WITHDRAWAL_CONFLICT', 'CRITICAL', { blockedUntil: '2026-12-31' }),
    notice('MISSING_ENTRY', 'WARNING', { date: TODAY }),
    notice('LOW_STOCK', 'WARNING', { daysRemaining: '2' }, { unit: null, batch: null }),
    notice('FEED_DEVIATION', 'WARNING', { date: '2026-12-27', feedKg: '60', targetKg: '94' }),
  ])('$type fits into one part', (n) => {
    expect(smsSize(smsText(n, BN)).segments).toBe(1);
  });

  it('never needs more than two', () => {
    const tasks = [vaccine('2026-12-25'), vaccine('2026-12-26')];
    for (const type of Object.values(AlertType)) {
      expect(smsSize(smsText(notice(type, 'CRITICAL', { tasks, date: TODAY }), BN)).segments).toBeLessThan(3);
    }
  });
});
