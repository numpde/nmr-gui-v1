import { requirePublicStringSchemaContract } from "./public-contract-source";

const JOB_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("JobListCursorToken");
const PROJECT_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("ProjectListCursorToken");
const ANALYSIS_KIND_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("AnalysisKindListCursorToken");
const ANALYSIS_RESULT_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("AnalysisResultListCursorToken");
const ANALYSIS_PROVIDER_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("AnalysisProviderListCursorToken");
const EXECUTION_ATTEMPT_LIST_CURSOR_CONTRACT =
  requirePublicStringSchemaContract("ExecutionAttemptListCursorToken");

declare const JOB_LIST_CURSOR_TYPE: unique symbol;
declare const PROJECT_LIST_CURSOR_TYPE: unique symbol;
declare const ANALYSIS_KIND_LIST_CURSOR_TYPE: unique symbol;
declare const ANALYSIS_RESULT_LIST_CURSOR_TYPE: unique symbol;
declare const ANALYSIS_PROVIDER_LIST_CURSOR_TYPE: unique symbol;
declare const EXECUTION_ATTEMPT_LIST_CURSOR_TYPE: unique symbol;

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
export type AnalysisProviderListCursorToken = string & {
  readonly [ANALYSIS_PROVIDER_LIST_CURSOR_TYPE]: true;
};
export type ExecutionAttemptListCursorToken = string & {
  readonly [EXECUTION_ATTEMPT_LIST_CURSOR_TYPE]: true;
};

export function isJobListCursorToken(
  value: unknown
): value is JobListCursorToken {
  return JOB_LIST_CURSOR_CONTRACT.matches(value);
}

export function isJobListCursorTokenOrNull(
  value: unknown
): value is JobListCursorToken | null {
  return value === null || isJobListCursorToken(value);
}

export function isProjectListCursorToken(
  value: unknown
): value is ProjectListCursorToken {
  return PROJECT_LIST_CURSOR_CONTRACT.matches(value);
}

export function isProjectListCursorTokenOrNull(
  value: unknown
): value is ProjectListCursorToken | null {
  return value === null || isProjectListCursorToken(value);
}

export function isAnalysisKindListCursorToken(
  value: unknown
): value is AnalysisKindListCursorToken {
  return ANALYSIS_KIND_LIST_CURSOR_CONTRACT.matches(value);
}

export function isAnalysisKindListCursorTokenOrNull(
  value: unknown
): value is AnalysisKindListCursorToken | null {
  return value === null || isAnalysisKindListCursorToken(value);
}

export function isAnalysisResultListCursorToken(
  value: unknown
): value is AnalysisResultListCursorToken {
  return ANALYSIS_RESULT_LIST_CURSOR_CONTRACT.matches(value);
}

export function isAnalysisResultListCursorTokenOrNull(
  value: unknown
): value is AnalysisResultListCursorToken | null {
  return value === null || isAnalysisResultListCursorToken(value);
}

export function isAnalysisProviderListCursorToken(
  value: unknown
): value is AnalysisProviderListCursorToken {
  return ANALYSIS_PROVIDER_LIST_CURSOR_CONTRACT.matches(value);
}

export function isAnalysisProviderListCursorTokenOrNull(
  value: unknown
): value is AnalysisProviderListCursorToken | null {
  return value === null || isAnalysisProviderListCursorToken(value);
}

export function isExecutionAttemptListCursorToken(
  value: unknown
): value is ExecutionAttemptListCursorToken {
  return EXECUTION_ATTEMPT_LIST_CURSOR_CONTRACT.matches(value);
}

export function isExecutionAttemptListCursorTokenOrNull(
  value: unknown
): value is ExecutionAttemptListCursorToken | null {
  return value === null || isExecutionAttemptListCursorToken(value);
}
