/**
 * Business dates are Asia/Dhaka calendar dates (DomainModel INV-12, LocalizationGuide §2).
 * Bangladesh uses UTC+06:00 all year (no daylight saving), so the offset is a constant and no
 * time-zone database is needed: this runs the same on Node, browsers and Hermes.
 */
export const DHAKA_OFFSET_MINUTES = 6 * 60;

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar date without time or zone, e.g. a record date or sale date ("2026-12-10"). */
export class LocalDate {
  private constructor(
    /** Days since 1970-01-01. */
    private readonly epochDay: number,
  ) {}

  /** Parses "YYYY-MM-DD"; throws on anything else, including impossible dates like 2026-02-30. */
  static parse(text: string): LocalDate {
    const m = ISO_DATE.exec(text);
    if (!m) throw new RangeError(`Not a YYYY-MM-DD date: "${text}"`);
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const ms = Date.UTC(year, month - 1, day);
    const check = new Date(ms);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      throw new RangeError(`Invalid calendar date: "${text}"`);
    }
    return new LocalDate(Math.round(ms / MS_PER_DAY));
  }

  /** Returns null instead of throwing (for validators). */
  static tryParse(text: string): LocalDate | null {
    try {
      return LocalDate.parse(text);
    } catch {
      return null;
    }
  }

  static of(year: number, month: number, day: number): LocalDate {
    return LocalDate.parse(
      `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    );
  }

  static fromEpochDay(epochDay: number): LocalDate {
    if (!Number.isSafeInteger(epochDay)) throw new RangeError(`Invalid epoch day ${epochDay}`);
    return new LocalDate(epochDay);
  }

  get year(): number {
    return this.utc().getUTCFullYear();
  }

  get month(): number {
    return this.utc().getUTCMonth() + 1;
  }

  get day(): number {
    return this.utc().getUTCDate();
  }

  toEpochDay(): number {
    return this.epochDay;
  }

  addDays(days: number): LocalDate {
    if (!Number.isSafeInteger(days)) throw new RangeError(`Days must be an integer, got ${days}`);
    return new LocalDate(this.epochDay + days);
  }

  /** Whole days from this date to `other` (positive when `other` is later). */
  daysUntil(other: LocalDate): number {
    return other.epochDay - this.epochDay;
  }

  compare(other: LocalDate): -1 | 0 | 1 {
    return this.epochDay < other.epochDay ? -1 : this.epochDay > other.epochDay ? 1 : 0;
  }

  isBefore(other: LocalDate): boolean {
    return this.epochDay < other.epochDay;
  }

  isAfter(other: LocalDate): boolean {
    return this.epochDay > other.epochDay;
  }

  equals(other: LocalDate): boolean {
    return this.epochDay === other.epochDay;
  }

  toString(): string {
    const d = this.utc();
    return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate(),
    ).padStart(2, '0')}`;
  }

  toJSON(): string {
    return this.toString();
  }

  private utc(): Date {
    return new Date(this.epochDay * MS_PER_DAY);
  }
}

/** The Asia/Dhaka business date at instant `nowUtc` (an entry at 23:30 in Dhaka stays on that day). */
export function dhakaDate(nowUtc: Date): LocalDate {
  const ms = nowUtc.getTime();
  if (Number.isNaN(ms)) throw new RangeError('Invalid instant');
  return LocalDate.fromEpochDay(Math.floor((ms + DHAKA_OFFSET_MINUTES * 60_000) / MS_PER_DAY));
}

/** Alias kept for the name used in SharedPackage §2. */
export const dhakaToday = dhakaDate;

/** Whole days between two dates (b − a). */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return a.daysUntil(b);
}

/** Start of the Dhaka day `date` as a UTC instant (00:00 Dhaka = 18:00 UTC the previous day). */
export function dhakaStartOfDayUtc(date: LocalDate): Date {
  return new Date(date.toEpochDay() * MS_PER_DAY - DHAKA_OFFSET_MINUTES * 60_000);
}
