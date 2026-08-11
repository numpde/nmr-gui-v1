import { tryParseJsonWithUniqueObjectNames } from "../../../protocol/strict-json";
import {
  findSmilesLikeCandidates,
  SMILES_CANDIDATE_OCCURRENCE_LIMIT,
  SMILES_DISCOVERY_CODE_UNIT_LIMIT,
  type SmilesCandidateOccurrences
} from "./smiles-like";

type PendingJsonValue = Readonly<{
  key?: string;
  value: unknown;
}>;

export function findResultSmilesCandidates(
  text: string
): SmilesCandidateOccurrences {
  if (text.length > SMILES_DISCOVERY_CODE_UNIT_LIMIT) {
    return findSmilesLikeCandidates(text);
  }
  const parsed = tryParseJsonWithUniqueObjectNames(text);
  if (!parsed.ok) return findSmilesLikeCandidates(text);

  const explicit = findExplicitSmilesValues(parsed.value);
  return explicit.values.length > 0
    ? explicit
    : findSmilesLikeCandidates(text);
}

function findExplicitSmilesValues(value: unknown): SmilesCandidateOccurrences {
  const values: string[] = [];
  const pending: PendingJsonValue[] = [{ value }];

  while (pending.length > 0) {
    const current = pending.pop()!;
    if (
      current.key === "smiles" &&
      typeof current.value === "string" &&
      current.value.length > 0
    ) {
      if (values.length === SMILES_CANDIDATE_OCCURRENCE_LIMIT) {
        return candidateOccurrences(values, true);
      }
      values.push(current.value);
      continue;
    }
    if (Array.isArray(current.value)) {
      for (let index = current.value.length - 1; index >= 0; index -= 1) {
        pending.push({ value: current.value[index] });
      }
      continue;
    }
    if (current.value === null || typeof current.value !== "object") continue;
    const entries = Object.entries(current.value);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, child] = entries[index]!;
      pending.push({ key, value: child });
    }
  }

  return candidateOccurrences(values, false);
}

function candidateOccurrences(
  values: string[],
  truncated: boolean
): SmilesCandidateOccurrences {
  return Object.freeze({ values: Object.freeze(values), truncated });
}
