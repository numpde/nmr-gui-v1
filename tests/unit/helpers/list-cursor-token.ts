import {
  isAnalysisProviderListCursorToken,
  isAnalysisKindListCursorToken,
  isAnalysisResultListCursorToken,
  isExecutionAttemptListCursorToken,
  isJobListCursorToken,
  isProjectListCursorToken,
  type AnalysisProviderListCursorToken,
  type AnalysisKindListCursorToken,
  type AnalysisResultListCursorToken,
  type ExecutionAttemptListCursorToken,
  type JobListCursorToken,
  type ProjectListCursorToken
} from "../../../src/api/list-cursor-token";

function requireTestCursor<Cursor extends string>(
  name: string,
  value: string,
  accepts: (candidate: unknown) => candidate is Cursor
): Cursor {
  if (!accepts(value)) {
    throw new Error(`${name} fixture must be a canonical cursor token.`);
  }
  return value;
}

export const testJobListCursor = (value: string): JobListCursorToken =>
  requireTestCursor("Job-list cursor", value, isJobListCursorToken);

export const testProjectListCursor = (value: string): ProjectListCursorToken =>
  requireTestCursor("Project-list cursor", value, isProjectListCursorToken);

export const testAnalysisKindListCursor = (
  value: string
): AnalysisKindListCursorToken =>
  requireTestCursor(
    "AnalysisKind-list cursor",
    value,
    isAnalysisKindListCursorToken
  );

export const testAnalysisResultListCursor = (
  value: string
): AnalysisResultListCursorToken =>
  requireTestCursor(
    "AnalysisResult-list cursor",
    value,
    isAnalysisResultListCursorToken
  );

export const testAnalysisProviderListCursor = (
  value: string
): AnalysisProviderListCursorToken =>
  requireTestCursor(
    "Analysis-provider-list cursor",
    value,
    isAnalysisProviderListCursorToken
  );

export const testExecutionAttemptListCursor = (
  value: string
): ExecutionAttemptListCursorToken =>
  requireTestCursor(
    "ExecutionAttempt-list cursor",
    value,
    isExecutionAttemptListCursorToken
  );
