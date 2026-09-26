import { validateAnalysisResultRef } from "../generated/nmr-api/validator-validateAnalysisResultRef.js";

declare const ANALYSIS_RESULT_REF_TYPE: unique symbol;

export type AnalysisResultRef = string & {
  readonly [ANALYSIS_RESULT_REF_TYPE]: true;
};

export function isAnalysisResultRef(
  value: unknown
): value is AnalysisResultRef {
  return validateAnalysisResultRef(value);
}
