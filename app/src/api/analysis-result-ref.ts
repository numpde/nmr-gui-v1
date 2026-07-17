import { requirePublicStringSchemaContract } from "./public-contract-source";

declare const ANALYSIS_RESULT_REF_TYPE: unique symbol;

export const ANALYSIS_RESULT_REF_PATTERN =
  requirePublicStringSchemaContract("AnalysisResultRef").pattern;

const ANALYSIS_RESULT_REF_RE = new RegExp(ANALYSIS_RESULT_REF_PATTERN);

export type AnalysisResultRef = string & {
  readonly [ANALYSIS_RESULT_REF_TYPE]: true;
};

export function isAnalysisResultRef(
  value: unknown
): value is AnalysisResultRef {
  return typeof value === "string" && ANALYSIS_RESULT_REF_RE.test(value);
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
