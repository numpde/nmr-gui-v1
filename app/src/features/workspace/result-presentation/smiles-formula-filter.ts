import {
  parseMolecularFormula,
  readMolecularFormulaTerm
} from "./molecular-formula";

type ElementCounts = ReadonlyMap<string, number>;
type FormulaConstraint = number | "any";

export type FormulaFilterQuery = Readonly<{
  constraints: ReadonlyMap<string, FormulaConstraint>;
  allowsUnspecifiedElements: boolean;
}>;

const ELEMENT_SYMBOLS = new Set(
  "H D T He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split(" ")
);

export function matchesMolecularFormulaFilter(
  formula: string | undefined,
  filter: string
): boolean {
  const normalizedFilter = normalizeFormulaFilter(filter);
  if (normalizedFilter === "" || normalizedFilter === "*") return true;
  const query = parseMolecularFormulaFilter(filter);
  return query !== undefined && matchesMolecularFormulaQuery(formula, query);
}

export function matchesMolecularFormulaQuery(
  formula: string | undefined,
  query: FormulaFilterQuery
): boolean {
  if (formula === undefined) return false;
  const formulaCounts = parseFormulaCounts(formula);
  if (formulaCounts === undefined) return false;

  const constraintsMatch = [...query.constraints].every(
    ([element, count]) => count === "any"
      ? formulaCounts.has(element)
      : formulaCounts.get(element) === count
  );
  if (!constraintsMatch) return false;
  if (query.allowsUnspecifiedElements) return true;
  return formulaCounts.size === query.constraints.size;
}

export function parseMolecularFormulaFilter(
  filter: string
): FormulaFilterQuery | undefined {
  const compact = normalizeFormulaFilter(filter);
  if (compact === "" || compact === "*" || compact.includes("**")) {
    return undefined;
  }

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
    if (term === undefined || !ELEMENT_SYMBOLS.has(term.element)) return undefined;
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

    if (constraints.has(term.element)) return undefined;
    constraints.set(term.element, term.count);
  }

  return Object.freeze({
    constraints,
    allowsUnspecifiedElements
  });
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

export function normalizeFormulaFilter(value: string): string {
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
