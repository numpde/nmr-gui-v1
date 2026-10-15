export type ResourceObservation = Readonly<{
  records: ReadonlyMap<string, unknown>;
  complete: boolean;
  /** Confirmed removals take precedence over retained records. */
  removed?: ReadonlySet<string>;
}>;

export function resourceRecords<Item>(
  items: readonly Item[],
  key: (item: Item) => string,
  complete: boolean
): ResourceObservation {
  return { records: new Map(items.map(item => [key(item), item])), complete };
}

/** Compare accepted JSON values, independently of allocation and property order. */
export function sameResourceValue(left: unknown, right: unknown): boolean {
  const pending: Array<readonly [unknown, unknown]> = [[left, right]];
  while (pending.length > 0) {
    const [a, b] = pending.pop()!;
    if (Object.is(a, b)) continue;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    for (const key of keys) {
      if (!Object.hasOwn(b, key)) return false;
      pending.push([(a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]]);
    }
  }
  return true;
}

export function resourceDataArrived(
  baseline: ResourceObservation | undefined,
  current: ResourceObservation
): boolean {
  for (const [key, value] of current.records) {
    if (current.removed?.has(key)) continue;
    if (!baseline?.records.has(key) || baseline.removed?.has(key) ||
        !sameResourceValue(baseline.records.get(key), value)) return true;
  }
  if (current.removed !== undefined && baseline !== undefined &&
      [...current.removed].some(key => baseline.records.has(key) && !baseline.removed?.has(key))) return true;
  return current.complete && baseline !== undefined &&
    [...baseline.records.keys()].some(key => !baseline.removed?.has(key) && !current.records.has(key));
}
