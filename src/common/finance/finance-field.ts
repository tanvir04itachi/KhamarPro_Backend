/**
 * Money in responses (NFR-SEC-04, AC-12). Response DTO properties marked @FinanceField() are removed
 * by ResponseEnvelopeInterceptor when the request lacks finance.view, so a worker never receives a
 * price, cost or profit, not even as null (SecurityAndAccessControl §3.4).
 */
const financeKeys = new WeakMap<object, Set<string>>();

export function FinanceField(): PropertyDecorator {
  return (target: object, key: string | symbol): void => {
    if (typeof key !== 'string') return;
    const own = financeKeys.get(target) ?? new Set<string>();
    own.add(key);
    financeKeys.set(target, own);
  };
}

/** Finance keys of an object's class, including inherited ones. */
function keysOf(value: object): ReadonlySet<string> {
  const keys = new Set<string>();
  for (
    let proto = Object.getPrototypeOf(value) as object | null;
    proto;
    proto = Object.getPrototypeOf(proto) as object | null
  ) {
    for (const k of financeKeys.get(proto) ?? []) keys.add(k);
  }
  return keys;
}

/**
 * A copy of `value` without finance fields, at any depth. Arrays and objects are walked; values that
 * serialise themselves (Decimal, Date: they have toJSON) are left as they are.
 */
export function stripFinanceFields<T>(value: T, depth = 0): T {
  if (depth > 32 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v: unknown) => stripFinanceFields(v, depth + 1)) as T;
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return value;
  const drop = keysOf(value);
  const out = Object.create(Object.getPrototypeOf(value) as object | null) as Record<string, unknown>;
  for (const [k, v] of Object.entries(value)) {
    if (!drop.has(k)) out[k] = stripFinanceFields(v, depth + 1);
  }
  return out as T;
}
