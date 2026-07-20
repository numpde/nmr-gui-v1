import { CanonizerUtil, Molecule } from "openchemlib";

export type CanonicalSmilesIdentity = Readonly<{
  withStereo: string;
  withoutStereo: string;
}>;

/** Derive toolkit-local identity keys without exposing them beyond this feature. */
export function canonicalizeSmiles(
  smiles: string
): CanonicalSmilesIdentity | undefined {
  try {
    const molecule = Molecule.fromSmiles(smiles);
    return Object.freeze({
      withStereo: CanonizerUtil.getIDCode(molecule, CanonizerUtil.NORMAL),
      withoutStereo: CanonizerUtil.getIDCode(molecule, CanonizerUtil.NOSTEREO)
    });
  } catch {
    // Regex candidates are deliberately permissive; an unparsable candidate is
    // an expected unclassified outcome, not a failure of the result viewer.
    return undefined;
  }
}
