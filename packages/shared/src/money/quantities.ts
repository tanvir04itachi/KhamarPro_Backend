import { Decimal, type DecimalInput, toDecimal } from './decimal';

/**
 * A decimal value with a fixed display/persist scale. Arithmetic keeps full precision;
 * `toString()` rounds half-up to the scale (DomainModel §5, DatabaseSchema §1.2).
 */
abstract class ScaledValue<T extends ScaledValue<T>> {
  protected constructor(
    readonly value: Decimal,
    readonly scale: number,
  ) {}

  protected abstract make(value: Decimal): T;

  plus(other: T | DecimalInput): T {
    return this.make(this.value.plus(unwrap(other)));
  }

  minus(other: T | DecimalInput): T {
    return this.make(this.value.minus(unwrap(other)));
  }

  times(factor: DecimalInput): T {
    return this.make(this.value.times(toDecimal(factor)));
  }

  dividedBy(divisor: DecimalInput): T {
    const d = toDecimal(divisor);
    if (d.isZero()) throw new RangeError('Division by zero');
    return this.make(this.value.dividedBy(d));
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isNegative(): boolean {
    return this.value.isNegative() && !this.value.isZero();
  }

  equals(other: T | DecimalInput): boolean {
    return this.value.equals(unwrap(other));
  }

  compare(other: T | DecimalInput): -1 | 0 | 1 {
    return this.value.comparedTo(unwrap(other)) as -1 | 0 | 1;
  }

  /** Rounded to the scale, half-up: the form used in JSON and the database. */
  round(): T {
    return this.make(this.value.toDecimalPlaces(this.scale, Decimal.ROUND_HALF_UP));
  }

  toDecimal(): Decimal {
    return this.value;
  }

  toString(): string {
    return this.value.toDecimalPlaces(this.scale, Decimal.ROUND_HALF_UP).toFixed(this.scale);
  }

  toJSON(): string {
    return this.toString();
  }
}

interface Scaled {
  readonly value: Decimal;
  readonly scale: number;
}

function isScaled(v: Scaled | DecimalInput): v is Scaled {
  return typeof v === 'object' && v !== null && 'scale' in v && 'value' in v;
}

function unwrap(v: Scaled | DecimalInput): Decimal {
  return isScaled(v) ? v.value : toDecimal(v);
}

/** BDT amount; NUMERIC(15,2); JSON "223400.00". */
export class Money extends ScaledValue<Money> {
  static readonly SCALE = 2;
  private constructor(value: Decimal) {
    super(value, Money.SCALE);
  }
  static of(value: DecimalInput): Money {
    return new Money(toDecimal(value));
  }
  static zero(): Money {
    return new Money(new Decimal(0));
  }
  protected make(value: Decimal): Money {
    return new Money(value);
  }
}

/** Weight in kg; NUMERIC(12,3); JSON "1920.000". */
export class Kg extends ScaledValue<Kg> {
  static readonly SCALE = 3;
  private constructor(value: Decimal) {
    super(value, Kg.SCALE);
  }
  static of(value: DecimalInput): Kg {
    return new Kg(toDecimal(value));
  }
  static zero(): Kg {
    return new Kg(new Decimal(0));
  }
  protected make(value: Decimal): Kg {
    return new Kg(value);
  }
}

/** Percentage, displayed with 2 dp ("96.00"); NUMERIC(7,3) when stored. */
export class Percent extends ScaledValue<Percent> {
  static readonly SCALE = 2;
  private constructor(value: Decimal) {
    super(value, Percent.SCALE);
  }
  static of(value: DecimalInput): Percent {
    return new Percent(toDecimal(value));
  }
  /** part / whole × 100, or null when whole is zero. */
  static ratio(part: DecimalInput, whole: DecimalInput): Percent | null {
    const w = toDecimal(whole);
    if (w.isZero()) return null;
    return new Percent(toDecimal(part).dividedBy(w).times(100));
  }
  protected make(value: Decimal): Percent {
    return new Percent(value);
  }
}

/** Sum of Money values. */
export function sumMoney(values: readonly Money[]): Money {
  return values.reduce((acc, v) => acc.plus(v), Money.zero());
}
