import type { CanonicalizedSmiles } from "./smiles-canonicalization";
import {
  matchesMolecularFormulaQuery,
  normalizeFormulaFilter,
  parseMolecularFormulaFilter,
  type FormulaFilterQuery
} from "./smiles-formula-filter";

export type MoleculeFilterInput = Readonly<
  | { kind: "none" }
  | { kind: "formula"; query: FormulaFilterQuery }
  | {
      kind: "structure";
      formulaFallback: FormulaFilterQuery | undefined;
      smiles: string;
    }
  | { kind: "invalid" }
>;

export type ResolvedMoleculeFilter = Readonly<
  | { kind: "none" }
  | { kind: "formula"; query: FormulaFilterQuery }
  | { kind: "structure"; query: CanonicalizedSmiles }
  | { kind: "invalid" }
>;

export type StructureIdentityKey = "withStereo" | "withoutStereo";

/** Applies the one-field formula/SMILES interpretation contract. */
export function classifyMoleculeFilterInput(value: string): MoleculeFilterInput {
  const smiles = value.trim();
  const compact = normalizeFormulaFilter(value);
  if (compact === "" || compact === "*") return Object.freeze({ kind: "none" });

  const formula = parseMolecularFormulaFilter(value);
  const hasInternalWhitespace = /\s/u.test(smiles);
  const hasFormulaSignal = /[\d₀-₉*]/u.test(value) || hasInternalWhitespace;
  if (formula !== undefined && hasFormulaSignal) {
    return Object.freeze({ kind: "formula", query: formula });
  }
  if (hasInternalWhitespace) {
    return formula === undefined
      ? Object.freeze({ kind: "invalid" })
      : Object.freeze({ kind: "formula", query: formula });
  }
  if (!hasCompleteSmilesLexicalForm(smiles)) {
    return Object.freeze({ kind: "invalid" });
  }
  return Object.freeze({
    kind: "structure",
    formulaFallback: formula,
    smiles
  });
}

export function resolveMoleculeFilter(
  input: MoleculeFilterInput,
  preparedStructure: CanonicalizedSmiles | undefined
): ResolvedMoleculeFilter {
  if (input.kind !== "structure") return input;
  if (preparedStructure !== undefined) {
    return Object.freeze({ kind: "structure", query: preparedStructure });
  }
  return input.formulaFallback === undefined
    ? Object.freeze({ kind: "invalid" })
    : Object.freeze({ kind: "formula", query: input.formulaFallback });
}

export function matchesMoleculeFilter(
  candidate: CanonicalizedSmiles | undefined,
  filter: ResolvedMoleculeFilter,
  structureIdentityKey: StructureIdentityKey
): boolean {
  if (filter.kind === "none" || filter.kind === "invalid") return true;
  if (filter.kind === "formula") {
    return matchesMolecularFormulaQuery(candidate?.formula, filter.query);
  }
  return candidate?.[structureIdentityKey] === filter.query[structureIdentityKey];
}

/** Rejects dangling or uncovered syntax before the permissive chemistry parser. */
function hasCompleteSmilesLexicalForm(value: string): boolean {
  if (value === "" || /\s/u.test(value)) return false;
  if (/[^A-Za-z0-9()[\]+\-*=#$:.\\/@%]/u.test(value)) return false;
  if (/^[.=#$:\\/@%+\-]/u.test(value)) return false;
  if (/[([.=#$:\\/@%+\-]$/u.test(value)) return false;

  const brackets: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]!;
    if (character === "[" || character === "(") brackets.push(character);
    if (character === "]" && brackets.pop() !== "[") return false;
    if (character === ")" && brackets.pop() !== "(") return false;
    if (character === "@" && !brackets.includes("[")) return false;
    if (character === "%") {
      const ringNumber = value.slice(index + 1, index + 3);
      if (!/^\d{2}$/u.test(ringNumber)) return false;
      index += 2;
    }
  }
  return brackets.length === 0;
}
