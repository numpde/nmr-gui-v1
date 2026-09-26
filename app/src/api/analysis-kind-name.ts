import { validateAnalysisKindName } from "./generated/validators.js";

export type AnalysisKindName = string;

export function isAnalysisKindName(value: unknown): value is AnalysisKindName {
  return validateAnalysisKindName(value);
}
