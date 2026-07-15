declare const ANALYSIS_KIND_REF_TYPE: unique symbol;

export const ANALYSIS_KIND_REF_MIN_LENGTH = 1;
export const ANALYSIS_KIND_REF_MAX_LENGTH = 128;
export const ANALYSIS_KIND_REF_PATTERN =
  "^[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?![\\s\\S])";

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
