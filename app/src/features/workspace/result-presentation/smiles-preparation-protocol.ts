import type { CanonicalizedSmiles } from "./smiles-canonicalization";

export type SmilesPreparationRequest = Readonly<{
  candidates: readonly (string | null)[];
}>;

export type SmilesPreparationResponse = Readonly<{
  canonicalized: readonly (CanonicalizedSmiles | null)[];
}>;
