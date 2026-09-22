import type { CanonicalizedSmiles } from "./smiles-canonicalization";
import { SMILES_CANDIDATE_OCCURRENCE_LIMIT } from "./smiles-like";
import type { SmilesPreparationRequest } from "./smiles-preparation-protocol";

const MAX_PREPARABLE_SMILES_CODE_UNITS = 256;
const MAX_TOTAL_PREPARATION_CODE_UNITS = 8_192;
const PREPARATION_TIMEOUT_MS = 5_000;

export type SmilesFilterPreparation = Readonly<
  | { kind: "not-admitted" }
  | { kind: "prepared"; canonicalized: CanonicalizedSmiles | undefined }
>;

/** Admit bounded batch work before it reaches the chemistry Worker. */
export function admitSmilesForPreparation(
  candidates: readonly string[]
): readonly (string | null)[] {
  if (candidates.length > SMILES_CANDIDATE_OCCURRENCE_LIMIT) {
    throw new RangeError(
      `SMILES preparation accepts at most ${SMILES_CANDIDATE_OCCURRENCE_LIMIT} candidates.`
    );
  }
  let remainingCodeUnits = MAX_TOTAL_PREPARATION_CODE_UNITS;
  const admissionByCandidate = new Map<string, string | null>();
  return Object.freeze(candidates.map((candidate) => {
    const priorAdmission = admissionByCandidate.get(candidate);
    if (priorAdmission !== undefined) return priorAdmission;
    if (
      candidate.length > MAX_PREPARABLE_SMILES_CODE_UNITS ||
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

/** Prepare candidates off the UI thread with cancellation and a finite deadline. */
export function prepareSmiles(
  candidates: readonly string[],
  signal: AbortSignal
): Promise<readonly (CanonicalizedSmiles | undefined)[]> {
  const admitted = admitSmilesForPreparation(candidates);
  return prepareAdmittedSmiles(admitted, signal);
}

function prepareAdmittedSmiles(
  admitted: readonly (string | null)[],
  signal: AbortSignal
): Promise<readonly (CanonicalizedSmiles | undefined)[]> {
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
        | { kind: "resolve"; value: readonly (CanonicalizedSmiles | undefined)[] }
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
      reason: new Error("SMILES preparation exceeded its browser time limit.")
    }), PREPARATION_TIMEOUT_MS);

    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) {
      cancel();
      return;
    }
    worker.onerror = () => finish({
      kind: "reject",
      reason: new Error("The SMILES preparation Worker failed.")
    });
    worker.onmessageerror = () => finish({
      kind: "reject",
      reason: new Error("The SMILES preparation Worker returned unreadable data.")
    });
    worker.onmessage = ({ data }: MessageEvent<unknown>) => {
      const canonicalized = readPreparationResponse(data, admitted.length);
      if (canonicalized === undefined) {
        finish({
          kind: "reject",
          reason: new Error("The SMILES preparation Worker returned invalid data.")
        });
        return;
      }
      finish({ kind: "resolve", value: canonicalized });
    };
    try {
      worker.postMessage({
        candidates: admitted
      } satisfies SmilesPreparationRequest);
    } catch (error) {
      finish({
        kind: "reject",
        reason: error instanceof Error
          ? error
          : new Error("The SMILES preparation Worker rejected its input.")
      });
    }
  });
}

export async function prepareSmilesFilter(
  smiles: string,
  signal: AbortSignal
): Promise<SmilesFilterPreparation> {
  const admitted = admitSmilesForPreparation([smiles]);
  if (admitted[0] === null) {
    return Object.freeze({ kind: "not-admitted" });
  }
  const [prepared] = await prepareAdmittedSmiles(admitted, signal);
  return Object.freeze({ kind: "prepared", canonicalized: prepared });
}

function readPreparationResponse(
  value: unknown,
  expectedLength: number
): readonly (CanonicalizedSmiles | undefined)[] | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("canonicalized" in value)
  ) {
    return undefined;
  }
  const { canonicalized: entries } = value;
  if (!Array.isArray(entries) || entries.length !== expectedLength) {
    return undefined;
  }
  const canonicalized: (CanonicalizedSmiles | undefined)[] = [];
  for (const entry of entries) {
    if (entry === null) {
      canonicalized.push(undefined);
    } else if (
      typeof entry === "object" &&
      typeof entry.smiles === "string" &&
      entry.smiles.length > 0 &&
      typeof entry.formula === "string" &&
      entry.formula.length > 0 &&
      typeof entry.withStereo === "string" &&
      entry.withStereo.length > 0 &&
      typeof entry.withoutStereo === "string" &&
      entry.withoutStereo.length > 0
    ) {
      canonicalized.push(Object.freeze({
        smiles: entry.smiles,
        formula: entry.formula,
        withStereo: entry.withStereo,
        withoutStereo: entry.withoutStereo
      }));
    } else {
      return undefined;
    }
  }
  return Object.freeze(canonicalized);
}

function abortError(): DOMException {
  return new DOMException("SMILES preparation was cancelled.", "AbortError");
}
