import { CanonizerUtil, Molecule } from "openchemlib";

export type CanonicalizedSmiles = Readonly<{
  smiles: string;
  formula?: string;
  withStereo: string;
  withoutStereo: string;
}>;

/** Parse once and derive the canonical depiction text and comparison keys. */
export function canonicalizeSmiles(
  smiles: string
): CanonicalizedSmiles | undefined {
  try {
    const molecule = Molecule.fromSmiles(smiles);
    return Object.freeze({
      smiles: molecule.toIsomericSmiles(),
      formula: molecule.getMolecularFormula().formula,
      withStereo: CanonizerUtil.getIDCode(molecule, CanonizerUtil.NORMAL),
      withoutStereo: CanonizerUtil.getIDCode(molecule, CanonizerUtil.NOSTEREO)
    });
  } catch {
    // Regex candidates are deliberately permissive; an unparsable candidate is
    // an expected unclassified outcome, not a failure of the result viewer.
    return undefined;
  }
}
