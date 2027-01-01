import { formatKg, formatMoney, formatNumber, type Language, toBnDigits } from '@khamarpro/shared';

import { LocalDate } from '../../shared/money';

/** Short month names (LocalizationGuide §4). */
export const MONTHS: Readonly<Record<Language, readonly string[]>> = {
  bn: ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

/** From which hour a part of the day has which name. Before the first it is still night. */
const PARTS_OF_DAY: readonly (readonly [number, string])[] = [
  [20, 'রাত'],
  [18, 'সন্ধ্যা'],
  [15, 'বিকাল'],
  [12, 'দুপুর'],
  [6, 'সকাল'],
  [4, 'ভোর'],
  [0, 'রাত'],
];
const DHAKA_OFFSET_MS = 6 * 3_600_000;

export type Text = Readonly<Record<Language, string>>;

/** Words, numbers and dates of one language, with its digits (LocalizationGuide §3, §4). */
export class Formatter {
  constructor(readonly lang: Language) {}

  text(text: Text): string {
    return text[this.lang];
  }

  number(value: string | number, dp = 0): string {
    return formatNumber(value, { dp, numerals: this.numerals });
  }

  money(value: string): string {
    return formatMoney(value, { numerals: this.numerals });
  }

  kg(value: string): string {
    return formatKg(value, { lang: this.lang, numerals: this.numerals });
  }

  /** "২৮ ডিসে ২০২৬"; takes YYYY-MM-DD. */
  date(date: string): string {
    const { day, month, year } = LocalDate.parse(date);
    return this.digits(`${day} ${MONTHS[this.lang][month - 1]} ${year}`);
  }

  /** "রাত ১:০৫" or "1:05 AM", in Dhaka. */
  time(at: Date): string {
    const local = new Date(at.getTime() + DHAKA_OFFSET_MS);
    const hour = local.getUTCHours();
    const clock = `${hour % 12 || 12}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
    if (this.lang === 'en') return `${clock} ${hour < 12 ? 'AM' : 'PM'}`;
    const part = PARTS_OF_DAY.find(([from]) => hour >= from)?.[1] ?? '';
    return this.digits(`${part} ${clock}`);
  }

  /** "01712-345678"; numbers are saved as +880…. */
  mobile(e164: string): string {
    return this.digits(e164.replace(/^\+880(\d{4})(\d{6})$/, '0$1-$2'));
  }

  private digits(text: string): string {
    return this.lang === 'bn' ? toBnDigits(text) : text;
  }

  private get numerals(): 'BN' | 'LATN' {
    return this.lang === 'bn' ? 'BN' : 'LATN';
  }
}
