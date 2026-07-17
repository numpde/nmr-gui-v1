import { requirePublicStringSchemaContract } from "./public-contract-source";

declare const ANALYSIS_RESULT_REF_TYPE: unique symbol;

const ANALYSIS_RESULT_REF_CONTRACT =
  requirePublicStringSchemaContract("AnalysisResultRef");

export type AnalysisResultRef = string & {
  readonly [ANALYSIS_RESULT_REF_TYPE]: true;
};

export function isAnalysisResultRef(
  value: unknown
): value is AnalysisResultRef {
  return ANALYSIS_RESULT_REF_CONTRACT.matches(value);
}

export function requireAnalysisResultRef(
  name: string,
  value: unknown
): AnalysisResultRef {
  if (!isAnalysisResultRef(value)) {
    throw new Error(`${name} must match the API AnalysisResultRef contract.`);
  }
  return value;
}
