import type { JobAnalysisResultListResult } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadResult } from "../../api/job-analysis-result-read";
import type { JobExecutionAttemptListResult } from "../../api/job-execution-attempt-list";
import type { JobProviderSelectionReadResult } from "../../api/job-provider-selection-read";
import type { JobReadResult } from "../../api/job-read";
import { problemSummary } from "../../api/problem-response";
import { redactText } from "../../diagnostics/redaction";

export type RedactableSignedReadResult = Exclude<
  | JobReadResult
  | JobProviderSelectionReadResult
  | JobExecutionAttemptListResult
  | JobAnalysisResultListResult
  | JobAnalysisResultReadResult,
  { status: "success" }
>;

export function redactedReadFailureMessage(
  result: RedactableSignedReadResult,
  secrets: readonly string[]
): string {
  const message = "message" in result
    ? result.message
    : `${problemSummary(result.problem)} (${result.httpStatus})`;
  return redactText(message, secrets);
}
