import { validateAnalysisKindName } from "../generated/nmr-api/validator-validateAnalysisKindName.js";

export type AnalysisKindName = string;

export function isAnalysisKindName(value: unknown): value is AnalysisKindName {
  return validateAnalysisKindName(value);
}
