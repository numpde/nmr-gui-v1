import {
  parseMolecularFormula,
  readMolecularFormulaTerm
} from "./molecular-formula";

type ElementCounts = ReadonlyMap<string, number>;
type FormulaConstraint = number | "any";

type FormulaFilterQuery = Readonly<{
  constraints: ReadonlyMap<string, FormulaConstraint>;
  allowsUnspecifiedElements: boolean;
}>;

export function matchesMolecularFormulaFilter(
  formula: string | undefined,
  filter: string
): boolean {
  const normalizedFilter = normalizeFormulaFilter(filter);
  if (normalizedFilter === "" || normalizedFilter === "*") return true;
  if (formula === undefined) return false;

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

    const term = readMolecularFormulaTerm(compact.slice(position));
    if (term === undefined) return undefined;
    position += term.length;

    const hasInternalCountWildcard = term.countText === "" &&
      compact[position] === "*" &&
      position + 1 < compact.length;
    if (hasInternalCountWildcard) {
      if (constraints.has(term.element)) return undefined;
      constraints.set(term.element, "any");
      position += 1;
      continue;
    }

    const previous = constraints.get(term.element);
    if (previous === "any") return undefined;
    constraints.set(term.element, (previous ?? 0) + term.count);
  }

  return Object.freeze({ constraints, allowsUnspecifiedElements });
}

const ASCII_DIGIT_BY_SUBSCRIPT: ReadonlyMap<string, string> = new Map([
  ["₀", "0"],
  ["₁", "1"],
  ["₂", "2"],
  ["₃", "3"],
  ["₄", "4"],
  ["₅", "5"],
  ["₆", "6"],
  ["₇", "7"],
  ["₈", "8"],
  ["₉", "9"]
]);

function normalizeFormulaFilter(value: string): string {
  const compactFilter = value.replace(/\s+/gu, "");
  return Array.from(
    compactFilter,
    (character) => ASCII_DIGIT_BY_SUBSCRIPT.get(character) ?? character
  ).join("");
}

function parseFormulaCounts(value: string): ElementCounts | undefined {
  const terms = parseMolecularFormula(value.replace(/\s+/gu, ""));
  if (terms === undefined) return undefined;
  const counts = new Map<string, number>();
  for (const term of terms) {
    counts.set(term.element, (counts.get(term.element) ?? 0) + term.count);
  }
  return counts;
}
