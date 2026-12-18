import {
  CLOCK,
  decodeCursor,
  DomainError,
  encodeCursor,
  FixedClock,
  isUuid7,
  pageLimit,
  SystemClock,
  toPage,
  uuid7,
  uuid7Timestamp,
} from './index';

describe('uuid7', () => {
  it('encodes the timestamp, version 7 and the RFC variant', () => {
    const id = uuid7(Date.UTC(2026, 11, 15, 0, 0, 0), (n) => new Uint8Array(n).fill(0xff));
    expect(isUuid7(id)).toBe(true);
    expect(id[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
    expect(uuid7Timestamp(id).toISOString()).toBe('2026-12-15T00:00:00.000Z');
  });

  it('sorts by creation time', () => {
    const a = uuid7(1_000);
    const b = uuid7(2_000);
    expect(a < b).toBe(true);
  });

  it('is random within the same millisecond', () => {
    expect(uuid7(5)).not.toBe(uuid7(5));
  });

  it('rejects invalid input', () => {
    expect(() => uuid7(-1)).toThrow(RangeError);
    expect(() => uuid7(1.5)).toThrow(RangeError);
    expect(isUuid7('0190a0f0-0000-4000-8000-000000000000')).toBe(false);
    expect(isUuid7(42)).toBe(false);
    expect(() => uuid7Timestamp('nope')).toThrow(RangeError);
  });
});

describe('cursor pagination', () => {
  it('round-trips a position', () => {
    const cursor = encodeCursor({ key: '2026-12-15', id: 'abc' });
    expect(decodeCursor(cursor)).toEqual({ key: '2026-12-15', id: 'abc' });
    expect(decodeCursor(encodeCursor({ key: 42, id: 'x' }))).toEqual({ key: 42, id: 'x' });
  });

  it.each(['%%%', Buffer.from('{"a":1}').toString('base64url'), Buffer.from('[1,2]').toString('base64url')])(
    'rejects the malformed cursor %s with VALIDATION_FAILED',
    (bad) => {
      expect(() => decodeCursor(bad)).toThrow(DomainError);
      try {
        decodeCursor(bad);
      } catch (e) {
        expect((e as DomainError).code).toBe('VALIDATION_FAILED');
        expect((e as DomainError).details).toEqual([{ field: 'cursor', issue: 'invalid' }]);
      }
    },
  );

  it('clamps the page size to 1…200 with a default of 50', () => {
    expect(pageLimit()).toBe(50);
    expect(pageLimit(Number.NaN)).toBe(50);
    expect(pageLimit(0)).toBe(1);
    expect(pageLimit(500)).toBe(200);
    expect(pageLimit(25.9)).toBe(25);
  });

  it('builds a page from limit + 1 rows', () => {
    const rows = [1, 2, 3].map((n) => ({ id: `id${n}`, n }));
    const page = toPage(rows, 2, (r) => ({ key: r.n, id: r.id }));
    expect(page.items).toHaveLength(2);
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ key: 2, id: 'id2' });
    expect(toPage(rows, 3, (r) => ({ key: r.n, id: r.id })).nextCursor).toBeNull();
  });
});

describe('Clock', () => {
  it('FixedClock gives the Asia/Dhaka business date', () => {
    // 18:30 UTC = 00:30 next day in Dhaka (UTC+6).
    const clock = new FixedClock('2026-12-15T18:30:00Z');
    expect(clock.today().toString()).toBe('2026-12-16');
    clock.set('2026-12-15T17:59:59Z');
    expect(clock.today().toString()).toBe('2026-12-15');
    clock.advance(1_000);
    expect(clock.now().toISOString()).toBe('2026-12-15T18:00:00.000Z');
    expect(clock.today().toString()).toBe('2026-12-16');
  });

  it('FixedClock rejects an invalid instant and returns copies', () => {
    expect(() => new FixedClock('not a date')).toThrow(RangeError);
    const clock = new FixedClock('2026-01-01T00:00:00Z');
    clock.now().setTime(0);
    expect(clock.now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('SystemClock follows the real time', () => {
    const before = Date.now();
    const clock = new SystemClock();
    expect(clock.now().getTime()).toBeGreaterThanOrEqual(before);
    expect(clock.today().toString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof CLOCK).toBe('symbol');
  });
});

describe('DomainError', () => {
  it('takes the HTTP status from the shared catalogue', () => {
    expect(new DomainError('POPULATION_EXCEEDED').httpStatus).toBe(422);
    expect(new DomainError('NOT_FOUND').httpStatus).toBe(404);
    const e = new DomainError('VALIDATION_FAILED', [{ field: 'qty', issue: 'min', limit: 1 }]);
    expect(e.httpStatus).toBe(400);
    expect(e.details).toEqual([{ field: 'qty', issue: 'min', limit: 1 }]);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('DomainError');
  });
});
