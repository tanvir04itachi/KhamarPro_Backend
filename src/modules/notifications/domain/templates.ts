import { type AlertSeverity, type AlertType } from '@prisma/client';
import { formatNumber, type Language, type Numerals, toBnDigits } from '@khamarpro/shared';

import { type NoticeReason } from '../../../jobs/queue-names';
import { LocalDate } from '../../../shared/money';

/** What a message is about; kept with the notification as it was then. */
export interface MessageParams {
  readonly farm: string;
  readonly unit: string | null;
  readonly batch: string | null;
  /** The params of the alert (APIEndpoint §18). */
  readonly figures: Readonly<Record<string, unknown>>;
}

export interface Notice extends MessageParams {
  readonly type: AlertType;
  readonly severity: AlertSeverity;
  readonly reason: NoticeReason;
}

export interface Reader {
  readonly language: Language;
  readonly numerals: Numerals;
  /** In Dhaka. */
  readonly today: LocalDate;
}

export interface Text {
  readonly title: string;
  readonly body: string;
}

/** The types that exist so far; a step that builds another one adds its texts here. */
const TITLES: Readonly<Partial<Record<AlertType, Readonly<Record<Language, string>>>>> = {
  MORTALITY_SPIKE: { bn: 'মৃত্যুহার বৃদ্ধি', en: 'High mortality' },
  FEED_DEVIATION: { bn: 'খাবারের পরিমাণ অস্বাভাবিক', en: 'Feed off target' },
  FCR_DRIFT: { bn: 'এফসিআর বেশি', en: 'High FCR' },
  WEIGHT_LAG: { bn: 'ওজন কম', en: 'Low weight' },
  MISSING_ENTRY: { bn: 'হিসাব বাকি', en: 'Record missing' },
  VACCINATION_DUE: { bn: 'টিকার সময়', en: 'Vaccination due' },
  VACCINATION_OVERDUE: { bn: 'টিকা বাকি', en: 'Vaccination overdue' },
  SAMPLING_DUE: { bn: 'ওজন মাপার সময়', en: 'Weighing due' },
  LOW_STOCK: { bn: 'ফিড স্টক কম', en: 'Low feed stock' },
  EXPIRY: { bn: 'মেয়াদ শেষের পথে', en: 'Stock expiring' },
  NOTIFIABLE_DISEASE: { bn: 'গুরুতর রোগের সন্দেহ', en: 'Notifiable disease suspected' },
  WITHDRAWAL_CONFLICT: { bn: 'ওষুধ বিরতি চলছে', en: 'Sale within a withdrawal period' },
};
const OTHER = { bn: 'নতুন সতর্কতা', en: 'New alert' };
const NOBODY_REACTED = { bn: 'কেউ সাড়া দেয়নি', en: 'Nobody has reacted' };

const MONTHS = {
  bn: ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const DAYS: Readonly<Record<Language, Readonly<Record<number, string>>>> = {
  bn: { [-1]: 'গতকাল', 0: 'আজ', 1: 'আগামীকাল' },
  en: { [-1]: 'yesterday', 0: 'today', 1: 'tomorrow' },
};

/** The words and numbers of a notice, for one reader. */
class Words {
  readonly farm: string;
  readonly batch: string;
  /** The shed or pond; of a farm as a whole, the farm. */
  readonly unit: string;

  constructor(
    private readonly notice: Notice,
    private readonly reader: Reader,
  ) {
    this.farm = notice.farm;
    this.unit = notice.unit ?? notice.farm;
    this.batch = notice.batch ?? this.unit;
  }

  number(key: string, dp = 0): string {
    const value = this.notice.figures[key];
    return typeof value === 'string' || typeof value === 'number' ? this.format(value, dp) : '?';
  }

  day(date: unknown = this.notice.figures['date']): string {
    const at = typeof date === 'string' ? LocalDate.tryParse(date) : null;
    if (!at) return '?';
    const { language, today } = this.reader;
    const near = DAYS[language][today.daysUntil(at)];
    return near ?? this.digits(`${at.day} ${MONTHS[language][at.month - 1]}`);
  }

  until(): string {
    return this.day(this.notice.figures['blockedUntil']);
  }

  /** The first task, and how many more there are. */
  tasks(): { readonly name: string; readonly day: string } {
    const { tasks } = this.notice.figures;
    const list = (Array.isArray(tasks) ? tasks : []) as readonly Readonly<Record<string, unknown>>[];
    const name = list[0]?.[this.reader.language === 'bn' ? 'nameBn' : 'nameEn'];
    const more = list.length > 1 ? ` +${this.format(list.length - 1, 0)}` : '';
    return { name: `${typeof name === 'string' ? name : '?'}${more}`, day: this.day(list[0]?.['dueDate']) };
  }

  private format(value: string | number, dp: number): string {
    return formatNumber(value, {
      dp,
      numerals: this.reader.language === 'bn' ? this.reader.numerals : 'LATN',
    });
  }

  private digits(text: string): string {
    return this.reader.language === 'bn' && this.reader.numerals === 'BN' ? toBnDigits(text) : text;
  }
}

/** LocalizationGuide §8: short, and the deed that is wanted at the end. */
function bodyBn(type: AlertType, w: Words): string {
  switch (type) {
    case 'MORTALITY_SPIKE':
      return `${w.unit}: ${w.day()} ${w.number('mortality')}টি মারা গেছে (${w.number('pct', 2)}%)। ডাক্তার ডাকুন।`;
    case 'NOTIFIABLE_DISEASE':
      return `${w.unit}: গুরুতর রোগের সন্দেহ। এখনই ডাক্তার ডাকুন।`;
    case 'WITHDRAWAL_CONFLICT':
      return `${w.unit}: ওষুধ বিরতি ${w.until()} পর্যন্ত। এর আগে বিক্রি করবেন না।`;
    case 'FEED_DEVIATION':
      return `${w.unit}: ${w.day()} খাবার ${w.number('feedKg')} কেজি, লক্ষ্য ${w.number('targetKg')} কেজি। দেখুন।`;
    case 'FCR_DRIFT':
      return `${w.unit}: এফসিআর ${w.number('fcr', 2)}, লক্ষ্য ${w.number('targetFcr', 2)}। অ্যাপে দেখুন।`;
    case 'WEIGHT_LAG':
      return `${w.unit}: গড় ওজন লক্ষ্যের চেয়ে ${w.number('belowPct', 1)}% কম। অ্যাপে দেখুন।`;
    case 'MISSING_ENTRY':
      return w.day() === DAYS.bn[0]
        ? `${w.batch}: আজকের হিসাব দেওয়া হয়নি। দয়া করে লিখুন।`
        : `${w.batch}: ${w.day()} হিসাব দেওয়া হয়নি। দয়া করে লিখুন।`;
    case 'VACCINATION_DUE':
      return `${w.farm}: ${w.batch} এ ${w.tasks().name} ${w.tasks().day}। অ্যাপে চিহ্ন দিন।`;
    case 'VACCINATION_OVERDUE':
      return `${w.farm}: ${w.batch} এ ${w.tasks().name} বাকি (${w.tasks().day})। অ্যাপে চিহ্ন দিন।`;
    case 'SAMPLING_DUE':
      return `${w.batch}: ওজন মাপার দিন ${w.tasks().day}। মেপে অ্যাপে লিখুন।`;
    case 'LOW_STOCK':
      return `${w.farm}: ফিড আর প্রায় ${w.number('daysRemaining')} দিন চলবে। অর্ডার দিন।`;
    case 'EXPIRY':
      return `${w.farm}: ${w.number('count')}টি পণ্যের মেয়াদ শেষের পথে। মজুদ দেখুন।`;
    default:
      return `${w.unit}: নতুন সতর্কতা। অ্যাপে দেখুন।`;
  }
}

/** SRS Appendix E. */
function bodyEn(type: AlertType, w: Words, place: string): string {
  switch (type) {
    case 'MORTALITY_SPIKE':
      return `${place}: ${w.number('mortality')} deaths ${w.day()} (${w.number('pct', 2)}%). Check the batch and call your vet.`;
    case 'NOTIFIABLE_DISEASE':
      return `${place}: a notifiable disease is suspected. Call your vet now.`;
    case 'WITHDRAWAL_CONFLICT':
      return `${place}: medicine withdrawal period until ${w.until()}. Do not sell before it is over.`;
    case 'FEED_DEVIATION':
      return `${place}: feed ${w.day()} ${w.number('feedKg')} kg, target ${w.number('targetKg')} kg. Please check.`;
    case 'FCR_DRIFT':
      return `${place}: FCR ${w.number('fcr', 2)}, target ${w.number('targetFcr', 2)}. Please check in the app.`;
    case 'WEIGHT_LAG':
      return `${place}: average weight ${w.number('belowPct', 1)}% below target. Please check in the app.`;
    case 'MISSING_ENTRY':
      return `No record for ${w.batch} ${w.day()}. Please add the data.`;
    case 'VACCINATION_DUE':
      return `${w.farm} batch ${w.batch}: ${w.tasks().name} due ${w.tasks().day}. Please mark done in the app.`;
    case 'VACCINATION_OVERDUE':
      return `${w.farm} batch ${w.batch}: ${w.tasks().name} was due ${w.tasks().day}. Please mark done in the app.`;
    case 'SAMPLING_DUE':
      return `${w.batch}: weighing due ${w.tasks().day}. Please weigh and record it in the app.`;
    case 'LOW_STOCK':
      return `Feed stock at ${w.farm} will last about ${w.number('daysRemaining')} days. Please reorder.`;
    case 'EXPIRY':
      return `${w.farm}: ${w.number('count')} stock items expire soon. Please check the stock.`;
    default:
      return `${place}: new alert. Please check in the app.`;
  }
}

/** For a push message and the list in the app. */
export function textOf(notice: Notice, reader: Reader): Text {
  const { language } = reader;
  const { type, reason, farm, unit } = notice;
  const title = (TITLES[type] ?? OTHER)[language];
  const words = new Words(notice, reader);
  const place = unit === null ? farm : `${farm} ${unit}`;
  if (reason === 'ESCALATED') {
    return {
      title: NOBODY_REACTED[language],
      body:
        language === 'bn'
          ? `${place}: ${title}। কেউ সাড়া দেয়নি। এখনই অ্যাপ দেখুন।`
          : `${place}: ${title}. Nobody has reacted yet. Open the app now.`,
    };
  }
  return {
    title,
    body: language === 'bn' ? bodyBn(type, words) : bodyEn(type, words, place),
  };
}

/** Long names would make an SMS cost more parts. Cuts between letters, never inside one. */
function clip(name: string, max: number): string {
  if (name.length <= max) return name;
  let out = '';
  for (const { segment } of new Intl.Segmenter('bn', { granularity: 'grapheme' }).segment(name)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out.trimEnd();
}

/** Bangla comes from the sender name KhamarPro; in English the text says it too (SRS Appendix E). */
export function smsText(notice: Notice, reader: Reader): string {
  const { body } = textOf(
    {
      ...notice,
      farm: clip(notice.farm, 15),
      unit: notice.unit === null ? null : clip(notice.unit, 12),
      batch: notice.batch === null ? null : clip(notice.batch, 12),
    },
    reader,
  );
  const critical = notice.severity === 'CRITICAL';
  if (reader.language === 'bn') return critical ? `সতর্ক! ${body}` : body;
  return `KhamarPro${critical ? ' ALERT' : ''}: ${body}`;
}
