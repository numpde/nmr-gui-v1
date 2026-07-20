import {
  canonicalizeSmiles,
  type CanonicalSmilesIdentity
} from "./smiles-canonicalization";

type ComparisonRequest = Readonly<{
  candidates: readonly (string | null)[];
}>;

type ComparisonResponse = Readonly<{
  identities: readonly (CanonicalSmilesIdentity | null)[];
}>;

self.onmessage = ({ data }: MessageEvent<ComparisonRequest>) => {
  const byCandidate = new Map<string, CanonicalSmilesIdentity | undefined>();
  const identities = data.candidates.map((candidate) => {
    if (candidate === null) return null;
    if (!byCandidate.has(candidate)) {
      byCandidate.set(candidate, canonicalizeSmiles(candidate));
    }
    return byCandidate.get(candidate) ?? null;
  });
  self.postMessage({ identities } satisfies ComparisonResponse);
};
