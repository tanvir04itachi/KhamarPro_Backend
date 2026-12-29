/** The columns behind a DTO field: its snake_case name unless the entity says otherwise. */
export function columnsOf(
  field: string,
  columns: Readonly<Record<string, readonly string[]>> = {},
): readonly string[] {
  const own = Object.prototype.hasOwnProperty.call(columns, field) ? columns[field] : undefined;
  return own ?? [field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)];
}

export interface RecordVersions {
  readonly version: number;
  /** Column → version of its last change; a column that never changed is missing. */
  readonly fields: Readonly<Record<string, number>>;
}

/**
 * What happened to a record since the version the device edited (SyncProtocol §6.1). Changes the device
 * itself sent do not count: two edits in one outbox both name the version from before the first.
 */
export function changedSince(
  current: RecordVersions,
  baseVersion: number,
  ownVersions: ReadonlySet<number>,
): { readonly byOthers: boolean; column(name: string): boolean } {
  const foreign = (version: number): boolean => version > baseVersion && !ownVersions.has(version);
  let byOthers = false;
  for (let v = baseVersion + 1; v <= current.version && !byOthers; v += 1) byOthers = foreign(v);
  return {
    byOthers,
    column: (name) => (name === '*' ? byOthers : foreign(current.fields[name] ?? 1)),
  };
}
