import { validateAnalysisKindListCursorToken } from "../generated/nmr-api/validator-validateAnalysisKindListCursorToken.js";
import { validateAnalysisProviderListCursorToken } from "../generated/nmr-api/validator-validateAnalysisProviderListCursorToken.js";
import { validateAnalysisResultListCursorToken } from "../generated/nmr-api/validator-validateAnalysisResultListCursorToken.js";
import { validateExecutionAttemptListCursorToken } from "../generated/nmr-api/validator-validateExecutionAttemptListCursorToken.js";
import { validateJobListCursorToken } from "../generated/nmr-api/validator-validateJobListCursorToken.js";
import { validateProjectListCursorToken } from "../generated/nmr-api/validator-validateProjectListCursorToken.js";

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
  return validateJobListCursorToken(value);
}

export function isProjectListCursorToken(
  value: unknown
): value is ProjectListCursorToken {
  return validateProjectListCursorToken(value);
}

export function isAnalysisKindListCursorToken(
  value: unknown
): value is AnalysisKindListCursorToken {
  return validateAnalysisKindListCursorToken(value);
}

export function isAnalysisResultListCursorToken(
  value: unknown
): value is AnalysisResultListCursorToken {
  return validateAnalysisResultListCursorToken(value);
}

export function isAnalysisProviderListCursorToken(
  value: unknown
): value is AnalysisProviderListCursorToken {
  return validateAnalysisProviderListCursorToken(value);
}

export function isExecutionAttemptListCursorToken(
  value: unknown
): value is ExecutionAttemptListCursorToken {
  return validateExecutionAttemptListCursorToken(value);
}
