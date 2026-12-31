/** Asia/Dhaka, HH:mm; `end` is the next morning when it is earlier than `start`. */
export interface QuietHours {
  readonly start: string;
  readonly end: string;
}

export interface DisplayPrefs {
  readonly numerals: 'BN' | 'LATN';
  readonly highContrast: boolean;
  /** Null: off. */
  readonly quietHours: QuietHours | null;
}

const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Reads app_user.prefs; what is missing gets the default. */
export function displayPrefs(prefs: unknown): DisplayPrefs {
  const { numerals, highContrast, quietHours } = asObject(prefs);
  const { start, end } = asObject(quietHours);
  return {
    numerals: numerals === 'LATN' ? 'LATN' : 'BN',
    highContrast: highContrast === true,
    quietHours: typeof start === 'string' && typeof end === 'string' ? { start, end } : null,
  };
}
