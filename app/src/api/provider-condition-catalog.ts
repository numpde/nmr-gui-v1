import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { schema as conditionCodeSchema } from "../generated/nmr-api/schema-ExecutionAttemptConditionCode";
import { validateExecutionAttemptConditionCode } from "../generated/nmr-api/validator-validateExecutionAttemptConditionCode.js";

type ProviderConditionExplanation = Readonly<{
  code: string;
  message: string;
  next_action: string;
}>;
/** Admit the API-owned catalog; presentation does not infer recovery from codes. */
export function readProviderConditionCatalog(value: unknown) {
  const invalid = () => new Error("API provider condition catalog is missing or unsupported.");
  if (!isRecord(value) || !hasExactKeys(value, ["version", "conditions"]) ||
      value.version !== 1 || !isRecord(value.conditions) ||
      !hasExactKeys(value.conditions, ["retrying", "reconciling", "held"])) {
    throw invalid();
  }
  const byCode = new Map<string, ProviderConditionExplanation>();
  for (const entry of Object.values(value.conditions)) {
    if (!isRecord(entry) || !hasExactKeys(entry, ["code", "message", "next_action"]) ||
        !validateExecutionAttemptConditionCode(entry.code) ||
        typeof entry.message !== "string" || entry.message.trim().length === 0 ||
        typeof entry.next_action !== "string" || entry.next_action.trim().length === 0 ||
        byCode.has(entry.code)) throw invalid();
    byCode.set(entry.code, Object.freeze({
      code: entry.code, message: entry.message, next_action: entry.next_action
    }));
  }
  return Object.freeze({ get: (code: string) => byCode.get(code) });
}

export const PROVIDER_CONDITION_CATALOG = readProviderConditionCatalog(
  conditionCodeSchema.providerConditions
);
