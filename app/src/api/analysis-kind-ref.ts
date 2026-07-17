import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

declare const ANALYSIS_KIND_REF_TYPE: unique symbol;

const ANALYSIS_KIND_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("AnalysisKindRef");
export const ANALYSIS_KIND_REF_MIN_LENGTH =
  ANALYSIS_KIND_REF_CONTRACT.minLength;
export const ANALYSIS_KIND_REF_MAX_LENGTH =
  ANALYSIS_KIND_REF_CONTRACT.maxLength;
export const ANALYSIS_KIND_REF_PATTERN = ANALYSIS_KIND_REF_CONTRACT.pattern;

const ANALYSIS_KIND_REF_RE = new RegExp(ANALYSIS_KIND_REF_PATTERN);

export type AnalysisKindRef = string & {
  readonly [ANALYSIS_KIND_REF_TYPE]: true;
};

export function isAnalysisKindRef(value: unknown): value is AnalysisKindRef {
  return (
    typeof value === "string" &&
    value.length >= ANALYSIS_KIND_REF_MIN_LENGTH &&
    value.length <= ANALYSIS_KIND_REF_MAX_LENGTH &&
    ANALYSIS_KIND_REF_RE.test(value)
  );
}

export function requireAnalysisKindRef(
  name: string,
  value: unknown
): AnalysisKindRef {
  if (!isAnalysisKindRef(value)) {
    throw new Error(`${name} must match the API AnalysisKindRef contract.`);
  }
  return value;
}
