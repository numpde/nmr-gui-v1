export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[]
): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === expectedKeys.length &&
    expectedKeys.every((key) =>
      Object.prototype.hasOwnProperty.call(value, key)
    )
  );
}

export function parseUniqueArrayItems<Item, Identity>(
  values: readonly unknown[],
  parseItem: (value: unknown) => Item | undefined,
  identity: (item: Item) => Identity
): Item[] | undefined {
  const items: Item[] = [];
  const identities = new Set<Identity>();
  for (const value of values) {
    const item = parseItem(value);
    if (item === undefined) return undefined;
    const itemIdentity = identity(item);
    if (identities.has(itemIdentity)) return undefined;
    identities.add(itemIdentity);
    items.push(item);
  }
  return items;
}
