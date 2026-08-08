export type MolecularFormulaTerm = Readonly<{
  element: string;
  count: number;
  countText: string;
  length: number;
}>;

export function readMolecularFormulaTerm(
  value: string
): MolecularFormulaTerm | undefined {
  const match = /^([A-Z][a-z]?)(\d*)/u.exec(value);
  if (match === null) return undefined;
  const countText = match[2]!;
  const count = countText === "" ? 1 : Number(countText);
  if (!Number.isSafeInteger(count) || count < 1) return undefined;
  return Object.freeze({
    element: match[1]!,
    count,
    countText,
    length: match[0].length
  });
}

export function parseMolecularFormula(
  value: string
): readonly MolecularFormulaTerm[] | undefined {
  if (value === "") return undefined;
  const terms: MolecularFormulaTerm[] = [];
  let position = 0;
  while (position < value.length) {
    const term = readMolecularFormulaTerm(value.slice(position));
    if (term === undefined) return undefined;
    terms.push(term);
    position += term.length;
  }
  return Object.freeze(terms);
}
