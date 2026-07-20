import type { CanonicalSmilesIdentity } from "./smiles-canonicalization";

const MAX_COMPARISON_CANDIDATES = 100;
const MAX_COMPARABLE_SMILES_CODE_UNITS = 256;
const MAX_TOTAL_COMPARISON_CODE_UNITS = 8_192;
const COMPARISON_TIMEOUT_MS = 5_000;

type ComparisonResponse = Readonly<{
  identities: readonly (CanonicalSmilesIdentity | null)[];
}>;

/** Admit bounded batch work before it reaches the chemistry Worker. */
export function admitSmilesForComparison(
  candidates: readonly string[]
): readonly (string | null)[] {
  if (candidates.length > MAX_COMPARISON_CANDIDATES) {
    throw new RangeError(
      `SMILES comparison accepts at most ${MAX_COMPARISON_CANDIDATES} candidates.`
    );
  }
  let remainingCodeUnits = MAX_TOTAL_COMPARISON_CODE_UNITS;
  const admissionByCandidate = new Map<string, string | null>();
  return Object.freeze(candidates.map((candidate) => {
    const priorAdmission = admissionByCandidate.get(candidate);
    if (priorAdmission !== undefined) return priorAdmission;
    if (
      candidate.length > MAX_COMPARABLE_SMILES_CODE_UNITS ||
      candidate.length > remainingCodeUnits
    ) {
      admissionByCandidate.set(candidate, null);
      return null;
    }
    remainingCodeUnits -= candidate.length;
    admissionByCandidate.set(candidate, candidate);
    return candidate;
  }));
}

/** Compare candidates off the UI thread with cancellation and a finite deadline. */
export function compareSmiles(
  candidates: readonly string[],
  signal: AbortSignal
): Promise<readonly (CanonicalSmilesIdentity | undefined)[]> {
  const admitted = admitSmilesForComparison(candidates);
  if (admitted.length === 0) return Promise.resolve(Object.freeze([]));
  if (signal.aborted) return Promise.reject(abortError());

  const worker = new Worker(
    new URL("./smiles-canonicalization-worker.ts", import.meta.url),
    { type: "module" }
  );
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (
      outcome: Readonly<
        | { kind: "resolve"; value: readonly (CanonicalSmilesIdentity | undefined)[] }
        | { kind: "reject"; reason: Error }
      >
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      if (outcome.kind === "resolve") resolve(outcome.value);
      else reject(outcome.reason);
    };
    const cancel = () => finish({ kind: "reject", reason: abortError() });
    const timeout = setTimeout(() => finish({
      kind: "reject",
      reason: new Error("SMILES comparison exceeded its browser time limit.")
    }), COMPARISON_TIMEOUT_MS);

    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) {
      cancel();
      return;
    }
    worker.onerror = () => finish({
      kind: "reject",
      reason: new Error("The SMILES comparison Worker failed.")
    });
    worker.onmessageerror = () => finish({
      kind: "reject",
      reason: new Error("The SMILES comparison Worker returned unreadable data.")
    });
    worker.onmessage = ({ data }: MessageEvent<unknown>) => {
      const identities = readComparisonResponse(data, admitted.length);
      if (identities === undefined) {
        finish({
          kind: "reject",
          reason: new Error("The SMILES comparison Worker returned invalid data.")
        });
        return;
      }
      finish({ kind: "resolve", value: identities });
    };
    worker.postMessage({ candidates: admitted });
  });
}

function readComparisonResponse(
  value: unknown,
  expectedLength: number
): readonly (CanonicalSmilesIdentity | undefined)[] | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("identities" in value) ||
    !Array.isArray((value as ComparisonResponse).identities) ||
    (value as ComparisonResponse).identities.length !== expectedLength
  ) {
    return undefined;
  }
  const identities: (CanonicalSmilesIdentity | undefined)[] = [];
  for (const identity of (value as ComparisonResponse).identities) {
    if (identity === null) {
      identities.push(undefined);
    } else if (
      typeof identity === "object" &&
      typeof identity.withStereo === "string" &&
      identity.withStereo.length > 0 &&
      typeof identity.withoutStereo === "string" &&
      identity.withoutStereo.length > 0
    ) {
      identities.push(Object.freeze({
        withStereo: identity.withStereo,
        withoutStereo: identity.withoutStereo
      }));
    } else {
      return undefined;
    }
  }
  return Object.freeze(identities);
}

function abortError(): DOMException {
  return new DOMException("SMILES comparison was cancelled.", "AbortError");
}
