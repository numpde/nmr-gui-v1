import {
  canonicalizeSmiles,
  type CanonicalizedSmiles
} from "./smiles-canonicalization";

type PreparationRequest = Readonly<{
  candidates: readonly (string | null)[];
}>;

type PreparationResponse = Readonly<{
  canonicalized: readonly (CanonicalizedSmiles | null)[];
}>;

self.onmessage = ({ data }: MessageEvent<PreparationRequest>) => {
  const byCandidate = new Map<string, CanonicalizedSmiles | undefined>();
  const canonicalized = data.candidates.map((candidate) => {
    if (candidate === null) return null;
    if (!byCandidate.has(candidate)) {
      byCandidate.set(candidate, canonicalizeSmiles(candidate));
    }
    return byCandidate.get(candidate) ?? null;
  });
  self.postMessage({ canonicalized } satisfies PreparationResponse);
};
