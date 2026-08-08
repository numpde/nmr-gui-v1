type ElementCounts = ReadonlyMap<string, number>;
type FormulaConstraint = number | "any";

type FormulaFilterQuery = Readonly<{
  constraints: ReadonlyMap<string, FormulaConstraint>;
  allowsUnspecifiedElements: boolean;
}>;

export function matchesMolecularFormulaFilter(
  formula: string,
  filter: string
): boolean {
  const normalizedFilter = normalizeFormulaFilter(filter);
  if (normalizedFilter === "" || normalizedFilter === "*") return true;

  const formulaCounts = parseFormulaCounts(formula);
  const query = parseFormulaFilterQuery(normalizedFilter);
  if (formulaCounts === undefined || query === undefined) return false;

  const constraintsMatch = [...query.constraints].every(
    ([element, count]) => count === "any"
      ? formulaCounts.has(element)
      : formulaCounts.get(element) === count
  );
  if (!constraintsMatch) return false;
  if (query.allowsUnspecifiedElements) return true;
  return formulaCounts.size === query.constraints.size;
}

function parseFormulaFilterQuery(
  compact: string
): FormulaFilterQuery | undefined {
  if (compact.includes("**")) return undefined;

  const constraints = new Map<string, FormulaConstraint>();
  let allowsUnspecifiedElements = false;
  let position = 0;

  while (position < compact.length) {
    if (compact[position] === "*") {
      allowsUnspecifiedElements = true;
      position += 1;
      continue;
    }

    const match = /^([A-Z][a-z]?)(\d*)/u.exec(compact.slice(position));
    if (match === null) return undefined;
    const element = match[1]!;
    const digits = match[2]!;
    position += match[0].length;

    const hasInternalCountWildcard = digits === "" &&
      compact[position] === "*" &&
      position + 1 < compact.length;
    if (hasInternalCountWildcard) {
      if (constraints.has(element)) return undefined;
      constraints.set(element, "any");
      position += 1;
      continue;
    }

    const count = digits === "" ? 1 : Number(digits);
    if (!Number.isSafeInteger(count) || count < 1) return undefined;
    const previous = constraints.get(element);
    if (previous === "any") return undefined;
    constraints.set(element, (previous ?? 0) + count);
  }

  return Object.freeze({ constraints, allowsUnspecifiedElements });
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
