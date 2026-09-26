import { validateAnalysisKindRef } from "../generated/nmr-api/validator-validateAnalysisKindRef.js";

declare const ANALYSIS_KIND_REF_TYPE: unique symbol;

export type AnalysisKindRef = string & {
  readonly [ANALYSIS_KIND_REF_TYPE]: true;
};

export function isAnalysisKindRef(value: unknown): value is AnalysisKindRef {
  return validateAnalysisKindRef(value);
}
