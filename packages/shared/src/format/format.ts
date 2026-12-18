import { Decimal, type DecimalInput, toDecimal } from '../money/decimal';

/**
 * Number and money formatting (LocalizationGuide §3). Grouping and Bangla digits are done by hand,
 * not with Intl.NumberFormat, so Node, browsers and Hermes print exactly the same string.
 */
export type Numerals = 'BN' | 'LATN';
export type MoneyGrouping = 'LAKH' | 'INTL';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;
const THIN_SPACE = '\u2009';
const MINUS = '\u2212';
export const TAKA = '৳';

/** Replaces 0–9 with ০–৯. Other characters are kept. */
export function toBnDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] as string);
}

/** Replaces ০–৯ with 0–9. Other characters are kept. */
export function toLatnDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d as (typeof BN_DIGITS)[number])));
}

/** "12345678" → "1,23,45,678" (LAKH) or "12,345,678" (INTL). Input is unsigned digits. */
function groupInteger(digits: string, grouping: MoneyGrouping): string {
  if (grouping === 'INTL' || digits.length <= 3) {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

export interface NumberFormatOptions {
  /** Decimal places, rounded half-up (default 0). */
  readonly dp?: number;
  readonly numerals?: Numerals;
  readonly grouping?: MoneyGrouping;
}

/** Formats a decimal with grouping and the chosen digits; negatives use U+2212 (−). */
export function formatNumber(value: DecimalInput, options: NumberFormatOptions = {}): string {
  const dp = options.dp ?? 0;
  const rounded = toDecimal(value).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
  const negative = rounded.isNegative() && !rounded.isZero();
  const [intPart, fracPart] = rounded.abs().toFixed(dp).split('.') as [string, string | undefined];
  const text = `${negative ? MINUS : ''}${groupInteger(intPart, options.grouping ?? 'LAKH')}${
    fracPart === undefined ? '' : `.${fracPart}`
  }`;
  return options.numerals === 'BN' ? toBnDigits(text) : text;
}

export interface MoneyFormatOptions {
  readonly numerals?: Numerals;
  readonly grouping?: MoneyGrouping;
  /** 0 for cards (whole taka), 2 for ledgers, invoices and PDFs (default 2). */
  readonly dp?: 0 | 2;
}

/** "৳ 2,23,400.00", "৳ ২,২৩,৪০০", "−৳ ৫,০০০" (thin space after ৳; LocalizationGuide §3.2). */
export function formatMoney(value: DecimalInput, options: MoneyFormatOptions = {}): string {
  const d = toDecimal(value);
  const negative = d.isNegative() && !d.toDecimalPlaces(options.dp ?? 2, Decimal.ROUND_HALF_UP).isZero();
  const body = formatNumber(d.abs(), {
    dp: options.dp ?? 2,
    grouping: options.grouping ?? 'LAKH',
    ...(options.numerals ? { numerals: options.numerals } : {}),
  });
  return `${negative ? MINUS : ''}${TAKA}${THIN_SPACE}${body}`;
}

/** Dashboard short form: "৳ ২.২৩ লাখ", "৳ 1.23 crore" (lakh = 1,00,000; crore = 1,00,00,000). */
export function formatMoneyShort(
  value: DecimalInput,
  options: { readonly numerals?: Numerals; readonly lang?: 'bn' | 'en' } = {},
): string {
  const d = toDecimal(value);
  const abs = d.abs();
  const lang = options.lang ?? 'bn';
  const numberOpts = options.numerals ? { numerals: options.numerals } : {};
  let body: string;
  if (abs.greaterThanOrEqualTo(10_000_000)) {
    body = `${formatNumber(abs.dividedBy(10_000_000), { dp: 2, ...numberOpts })} ${lang === 'bn' ? 'কোটি' : 'crore'}`;
  } else if (abs.greaterThanOrEqualTo(100_000)) {
    body = `${formatNumber(abs.dividedBy(100_000), { dp: 2, ...numberOpts })} ${lang === 'bn' ? 'লাখ' : 'lakh'}`;
  } else {
    body = formatNumber(abs, { dp: 0, ...numberOpts });
  }
  const negative = d.isNegative() && !d.isZero();
  return `${negative ? MINUS : ''}${TAKA}${THIN_SPACE}${body}`;
}

/** Weight with 3 dp and the unit: "1,920.000 kg" / "১,৯২০.০০০ কেজি". */
export function formatKg(
  value: DecimalInput,
  options: { readonly numerals?: Numerals; readonly lang?: 'bn' | 'en'; readonly dp?: number } = {},
): string {
  const n = formatNumber(value, {
    dp: options.dp ?? 3,
    ...(options.numerals ? { numerals: options.numerals } : {}),
  });
  return `${n} ${(options.lang ?? 'bn') === 'bn' ? 'কেজি' : 'kg'}`;
}

const LOCALIZED_DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * Parses user input that may use Bangla or Latin digits, grouping commas, spaces, U+2212 or "-"
 * (LocalizationGuide §3.3). Returns a canonical decimal string ("1234.5") or null if invalid.
 * Never produces a binary float.
 */
export function parseLocalizedDecimal(input: string): string | null {
  const normalised = toLatnDigits(input)
    .trim()
    .replace(/[\s\u2009\u00a0]/g, '')
    .replace(/,/g, '')
    .replace(/^\u2212/, '-')
    .replace(/^\+/, '');
  if (!LOCALIZED_DECIMAL.test(normalised)) return null;
  return new Decimal(normalised).toFixed();
}
