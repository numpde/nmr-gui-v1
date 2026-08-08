export type SignedReadFailureState =
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | {
      status: "problem" | "malformed-success";
      httpStatus: number;
      title: string;
    }
  | { status: "timeout" | "network-error"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string };

export type DiscoveryAttemptFailure =
  | SignedReadFailureState
  | { status: "invalid"; message: string };

export type DiscoveryFailure =
  | DiscoveryAttemptFailure
  | { status: "aggregation-conflict"; httpStatus: number; title: string };

/** Translate returned discovery failures into the redacted controller shape. */
export function discoveryFailureFromResult(
  result: Exclude<
    | ProjectListResult
    | AnalysisKindListResult
    | AnalysisProviderListResult
    | JobListResult,
    { status: "success" }
  >,
  secrets: readonly string[]
): SignedReadFailureState {
  if (result.status === "network-error" || result.status === "timeout") {
    return { status: result.status, message: redactText(result.message, secrets) };
  }
  if (result.status === "response-too-large") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    };
  }
  if (result.status === "authentication-failure") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      title: redactText(problemSummary(result.problem), secrets)
    };
  }
  return {
    status: result.status,
    httpStatus: result.httpStatus,
    title: redactText(problemSummary(result.problem), secrets)
  };
}
import { redactText } from "../../diagnostics/redaction";
import {
  problemSummary
} from "../../api/problem-response";
import type { JobListResult } from "../../api/job-list";
import type { ProjectListResult } from "../../api/project-list";
import type { AnalysisKindListResult } from "../../api/analysis-kind-list";
import type { AnalysisProviderListResult } from "../../api/analysis-provider-list";
