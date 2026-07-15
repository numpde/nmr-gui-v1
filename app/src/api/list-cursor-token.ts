const CANONICAL_BASE64URL_PATTERN =
  "^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-][AQgw]|[A-Za-z0-9_-]{2}[AEIMQUYcgkosw048]|[A-Za-z0-9_-]{4})(?![\\s\\S])";

export const JOB_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const PROJECT_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const ANALYSIS_KIND_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const ANALYSIS_RESULT_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;

const CANONICAL_BASE64URL_RE = new RegExp(CANONICAL_BASE64URL_PATTERN);

declare const JOB_LIST_CURSOR_TYPE: unique symbol;
declare const PROJECT_LIST_CURSOR_TYPE: unique symbol;
declare const ANALYSIS_KIND_LIST_CURSOR_TYPE: unique symbol;
declare const ANALYSIS_RESULT_LIST_CURSOR_TYPE: unique symbol;

export type JobListCursorToken = string & {
  readonly [JOB_LIST_CURSOR_TYPE]: true;
};
export type ProjectListCursorToken = string & {
  readonly [PROJECT_LIST_CURSOR_TYPE]: true;
};
export type AnalysisKindListCursorToken = string & {
  readonly [ANALYSIS_KIND_LIST_CURSOR_TYPE]: true;
};
export type AnalysisResultListCursorToken = string & {
  readonly [ANALYSIS_RESULT_LIST_CURSOR_TYPE]: true;
};

function isCanonicalBase64url(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_BASE64URL_RE.test(value);
}

export function isJobListCursorToken(
  value: unknown
): value is JobListCursorToken {
  return isCanonicalBase64url(value);
}

export function isJobListCursorTokenOrNull(
  value: unknown
): value is JobListCursorToken | null {
  return value === null || isJobListCursorToken(value);
}

export function isProjectListCursorToken(
  value: unknown
): value is ProjectListCursorToken {
  return isCanonicalBase64url(value);
}

export function isProjectListCursorTokenOrNull(
  value: unknown
): value is ProjectListCursorToken | null {
  return value === null || isProjectListCursorToken(value);
}

export function isAnalysisKindListCursorToken(
  value: unknown
): value is AnalysisKindListCursorToken {
  return isCanonicalBase64url(value);
}

export function isAnalysisKindListCursorTokenOrNull(
  value: unknown
): value is AnalysisKindListCursorToken | null {
  return value === null || isAnalysisKindListCursorToken(value);
}

export function isAnalysisResultListCursorToken(
  value: unknown
): value is AnalysisResultListCursorToken {
  return isCanonicalBase64url(value);
}

export function isAnalysisResultListCursorTokenOrNull(
  value: unknown
): value is AnalysisResultListCursorToken | null {
  return value === null || isAnalysisResultListCursorToken(value);
}
