type ElementCounts = ReadonlyMap<string, number>;

export function matchesMolecularFormulaFilter(
  formula: string,
  filter: string
): boolean {
  const normalizedFilter = normalizeFormulaFilter(filter);
  const wildcard = normalizedFilter.includes("*");
  if (normalizedFilter.includes("**")) return false;
  const query = normalizedFilter.replace(/\*/gu, "");
  if (query === "") return true;

  const formulaCounts = parseFormulaCounts(formula);
  const queryCounts = parseFormulaCounts(query);
  if (formulaCounts === undefined || queryCounts === undefined) return false;
  if (wildcard) {
    return [...queryCounts].every(
      ([element, count]) => formulaCounts.get(element) === count
    );
  }
  return formulaCounts.size === queryCounts.size &&
    [...queryCounts].every(
      ([element, count]) => formulaCounts.get(element) === count
    );
}

function normalizeFormulaFilter(value: string): string {
  return value.trim().replace(/\s+/gu, "");
}

function parseFormulaCounts(value: string): ElementCounts | undefined {
  const compact = value.replace(/\s+/gu, "");
  const counts = new Map<string, number>();
  let position = 0;
  while (position < compact.length) {
    const match = /^([A-Z][a-z]?)(\d*)/u.exec(compact.slice(position));
    if (match === null) return undefined;
    const element = match[1]!;
    const count = match[2] === "" ? 1 : Number(match[2]);
    if (!Number.isSafeInteger(count) || count < 1) return undefined;
    counts.set(element, (counts.get(element) ?? 0) + count);
    position += match[0].length;
  }
  return counts;
}
