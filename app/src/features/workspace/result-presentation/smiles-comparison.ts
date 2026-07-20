import type { CanonicalSmilesIdentity } from "./smiles-canonicalization";

export type EarlierSmilesRelations = Readonly<{
  sameStructure: readonly number[];
  sameWithoutStereo: readonly number[];
}>;

/** Relate each identity only to earlier numbered occurrences. */
export function relateEarlierSmiles(
  identities: readonly (CanonicalSmilesIdentity | undefined)[]
): readonly EarlierSmilesRelations[] {
  return Object.freeze(identities.map((identity, index) => {
    const sameStructure: number[] = [];
    const sameWithoutStereo: number[] = [];
    if (identity !== undefined) {
      for (let earlierIndex = 0; earlierIndex < index; earlierIndex += 1) {
        const earlier = identities[earlierIndex];
        if (earlier === undefined) continue;
        if (identity.withStereo === earlier.withStereo) {
          sameStructure.push(earlierIndex + 1);
        } else if (identity.withoutStereo === earlier.withoutStereo) {
          sameWithoutStereo.push(earlierIndex + 1);
        }
      }
    }
    return Object.freeze({
      sameStructure: Object.freeze(sameStructure),
      sameWithoutStereo: Object.freeze(sameWithoutStereo)
    });
  }));
}
