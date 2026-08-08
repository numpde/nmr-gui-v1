import {
  canonicalizeSmiles,
  type CanonicalizedSmiles
} from "./smiles-canonicalization";
import type {
  SmilesPreparationRequest,
  SmilesPreparationResponse
} from "./smiles-preparation-protocol";

self.onmessage = ({ data }: MessageEvent<SmilesPreparationRequest>) => {
  const byCandidate = new Map<string, CanonicalizedSmiles | undefined>();
  const canonicalized = data.candidates.map((candidate) => {
    if (candidate === null) return null;
    if (!byCandidate.has(candidate)) {
      byCandidate.set(candidate, canonicalizeSmiles(candidate));
    }
    return byCandidate.get(candidate) ?? null;
  });
  self.postMessage({ canonicalized } satisfies SmilesPreparationResponse);
};
