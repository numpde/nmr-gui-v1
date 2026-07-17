import {
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const ANALYSIS_KIND_NAME_CONTRACT =
  requireBoundedPublicStringExclusionContract("AnalysisKindName");

export type AnalysisKindName = string;

export function isAnalysisKindName(value: unknown): value is AnalysisKindName {
  return ANALYSIS_KIND_NAME_CONTRACT.matches(value);
}

export function requireAnalysisKindName(
  description: string,
  value: unknown
): AnalysisKindName {
  if (!isAnalysisKindName(value)) {
    throw new Error(
      `${description} must match the API AnalysisKindName contract.`
    );
  }
  return value;
}
