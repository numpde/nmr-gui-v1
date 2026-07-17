import { requirePublicStringSchemaContract } from "./public-contract-source";

export const JOB_LIST_CURSOR_PATTERN =
  requirePublicStringSchemaContract("JobListCursorToken").pattern;
export const PROJECT_LIST_CURSOR_PATTERN =
  requirePublicStringSchemaContract("ProjectListCursorToken").pattern;
export const ANALYSIS_KIND_LIST_CURSOR_PATTERN =
  requirePublicStringSchemaContract("AnalysisKindListCursorToken").pattern;
export const ANALYSIS_RESULT_LIST_CURSOR_PATTERN =
  requirePublicStringSchemaContract("AnalysisResultListCursorToken").pattern;

const JOB_LIST_CURSOR_RE = new RegExp(JOB_LIST_CURSOR_PATTERN);
const PROJECT_LIST_CURSOR_RE = new RegExp(PROJECT_LIST_CURSOR_PATTERN);
const ANALYSIS_KIND_LIST_CURSOR_RE = new RegExp(
  ANALYSIS_KIND_LIST_CURSOR_PATTERN
);
const ANALYSIS_RESULT_LIST_CURSOR_RE = new RegExp(
  ANALYSIS_RESULT_LIST_CURSOR_PATTERN
);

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

export function isJobListCursorToken(
  value: unknown
): value is JobListCursorToken {
  return typeof value === "string" && JOB_LIST_CURSOR_RE.test(value);
}

export function isJobListCursorTokenOrNull(
  value: unknown
): value is JobListCursorToken | null {
  return value === null || isJobListCursorToken(value);
}

export function isProjectListCursorToken(
  value: unknown
): value is ProjectListCursorToken {
  return typeof value === "string" && PROJECT_LIST_CURSOR_RE.test(value);
}

export function isProjectListCursorTokenOrNull(
  value: unknown
): value is ProjectListCursorToken | null {
  return value === null || isProjectListCursorToken(value);
}

export function isAnalysisKindListCursorToken(
  value: unknown
): value is AnalysisKindListCursorToken {
  return typeof value === "string" && ANALYSIS_KIND_LIST_CURSOR_RE.test(value);
}

export function isAnalysisKindListCursorTokenOrNull(
  value: unknown
): value is AnalysisKindListCursorToken | null {
  return value === null || isAnalysisKindListCursorToken(value);
}

export function isAnalysisResultListCursorToken(
  value: unknown
): value is AnalysisResultListCursorToken {
  return (
    typeof value === "string" && ANALYSIS_RESULT_LIST_CURSOR_RE.test(value)
  );
}

export function isAnalysisResultListCursorTokenOrNull(
  value: unknown
): value is AnalysisResultListCursorToken | null {
  return value === null || isAnalysisResultListCursorToken(value);
}
