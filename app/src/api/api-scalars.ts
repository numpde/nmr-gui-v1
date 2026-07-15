import { isWellFormedUnicode } from "../protocol/unicode";

const CANONICAL_BASE64URL_PATTERN =
  "^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-][AQgw]|[A-Za-z0-9_-]{2}[AEIMQUYcgkosw048]|[A-Za-z0-9_-]{4})(?![\\s\\S])";

export const JOB_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const PROJECT_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const ANALYSIS_KIND_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const ANALYSIS_RESULT_LIST_CURSOR_PATTERN = CANONICAL_BASE64URL_PATTERN;
export const RESOURCE_REF_PATTERN =
  "^[a-z][a-z0-9_]*:[A-Za-z0-9_.-]+(?![\\s\\S])";
export const ANALYSIS_RESULT_REF_PATTERN =
  "^analysis_result:sha256:[0-9a-f]{64}(?![\\s\\S])";
export const FINGERPRINT_MIN_LENGTH = 71;
export const FINGERPRINT_MAX_LENGTH = 71;
export const FINGERPRINT_PATTERN =
  "^sha256:[0-9a-f]{64}(?![\\s\\S])";

const JOB_LIST_CURSOR_RE = new RegExp(JOB_LIST_CURSOR_PATTERN);
const PROJECT_LIST_CURSOR_RE = new RegExp(PROJECT_LIST_CURSOR_PATTERN);
const ANALYSIS_KIND_LIST_CURSOR_RE = new RegExp(
  ANALYSIS_KIND_LIST_CURSOR_PATTERN
);
const ANALYSIS_RESULT_LIST_CURSOR_RE = new RegExp(
  ANALYSIS_RESULT_LIST_CURSOR_PATTERN
);
const RESOURCE_REF_RE = new RegExp(RESOURCE_REF_PATTERN);
const ANALYSIS_RESULT_REF_RE = new RegExp(ANALYSIS_RESULT_REF_PATTERN);
const FINGERPRINT_RE = new RegExp(FINGERPRINT_PATTERN);
const CANONICAL_BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?(?![\s\S])/;
const PUBLIC_NON_EMPTY_TEXT_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/u;

export function isPublicNonEmptyText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isWellFormedUnicode(value) &&
    value.length > 0 &&
    value.trim() === value &&
    !PUBLIC_NON_EMPTY_TEXT_RE.test(value)
  );
}

export function isSha256Fingerprint(value: unknown): value is string {
  return typeof value === "string" && FINGERPRINT_RE.test(value);
}

export function isJobListCursorToken(value: unknown): value is string {
  return typeof value === "string" && JOB_LIST_CURSOR_RE.test(value);
}

export function isJobListCursorTokenOrNull(
  value: unknown
): value is string | null {
  return value === null || isJobListCursorToken(value);
}

export function isProjectListCursorToken(value: unknown): value is string {
  return typeof value === "string" && PROJECT_LIST_CURSOR_RE.test(value);
}

export function isProjectListCursorTokenOrNull(
  value: unknown
): value is string | null {
  return value === null || isProjectListCursorToken(value);
}

export function isAnalysisKindListCursorToken(
  value: unknown
): value is string {
  return typeof value === "string" && ANALYSIS_KIND_LIST_CURSOR_RE.test(value);
}

export function isAnalysisKindListCursorTokenOrNull(
  value: unknown
): value is string | null {
  return value === null || isAnalysisKindListCursorToken(value);
}

export function isResourceRef(value: unknown): value is string {
  return typeof value === "string" && RESOURCE_REF_RE.test(value);
}

export function isAnalysisResultListCursorToken(
  value: unknown
): value is string {
  return typeof value === "string" && ANALYSIS_RESULT_LIST_CURSOR_RE.test(value);
}

export function isAnalysisResultListCursorTokenOrNull(
  value: unknown
): value is string | null {
  return value === null || isAnalysisResultListCursorToken(value);
}

export function isAnalysisResultRef(value: unknown): value is string {
  return typeof value === "string" && ANALYSIS_RESULT_REF_RE.test(value);
}

export function canonicalBase64DecodedByteLength(
  value: unknown
): number | undefined {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    !CANONICAL_BASE64_RE.test(value)
  ) {
    return undefined;
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}
