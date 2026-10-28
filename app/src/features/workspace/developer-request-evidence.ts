import type { JobUploadSetReadResult } from "../../api/job-upload-set";
import type { SignedJsonMutationFailure } from "../../api/signed-json-mutation-failure";
import type { UploadReadResult } from "../../api/upload-read";
import type { UploadListResult } from "../../api/upload-list";
import type { AnalysisKindListResult } from "../../api/analysis-kind-list";
import type { AnalysisProviderListResult } from "../../api/analysis-provider-list";
import type { AuthenticationVerificationResult } from "../../api/authentication-verification";
import type { JobAnalysisResultListResult } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadResult } from "../../api/job-analysis-result-read";
import type { JobCancellationResult } from "../../api/job-cancellation";
import type { JobCreateResult } from "../../api/job-create";
import type { JobDescriptionUpdateResult } from "../../api/job-description-update";
import type { JobStateUpdateResult } from "../../api/job-state-update";
import type { JobDeletionResult } from "../../api/job-deletion";
import type { JobExecutionAttemptListResult } from "../../api/job-execution-attempt-list";
import type { JobListResult } from "../../api/job-list";
import type { JobReadResult } from "../../api/job-read";
import type { JobProviderSelectionReadResult } from "../../api/job-provider-selection-read";
import type { JobProviderSelectionUpdateResult } from "../../api/job-provider-selection-update";
import type { ProjectUsageResult } from "../../api/project-usage";
import type { ProjectListResult } from "../../api/project-list";
import { redactHeaderPreview, redactText } from "../../diagnostics/redaction";
import { developerSnapshotUrl } from "../../diagnostics/developer-snapshot-url";
import {
  problemSummary,
  type ProblemResponseEvidence
} from "../../api/problem-response";

import type { ReadRejection } from "./read-update";
import type {
  SignedReadRequestOwner,
  SignedRequestOwner
} from "./request-lifetime";
import { httpStatusLabel } from "../../diagnostics/http-status-presentation";

export type DeveloperOutcome =
  | {
      kind: "response";
      status: number;
      summary?: never;
      requestId?: never;
    }
  | {
      kind: "response";
      status: number;
      summary: string;
      certainty?: "unconfirmed";
      message?: string;
      requestId?: string;
      code?: string;
      uploadRef?: string;
      problemSource: ProblemResponseEvidence["problemSource"];
      contractIssues?: ProblemResponseEvidence["contractIssues"];
    }
  | {
      kind: "transport";
      cause: "timeout" | "network-error";
      message: string;
    }
  | {
      kind: "client";
      cause:
        | "malformed-response"
        | "response-too-large"
        | "aggregation-conflict";
      responseStatus: number;
      message: string;
    }
  | {
      kind: "client";
      cause: "response-processing-failure";
      responseStatus?: number;
      message: string;
    }
  | {
      kind: "client";
      cause: "port-failure" | "stopped-waiting";
      message: string;
    };

declare const developerSnapshotBrand: unique symbol;

export type DeveloperSnapshot<
  Owner extends SignedRequestOwner = SignedRequestOwner
> = Readonly<{
  owner: Owner;
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
  url: string;
  headers: Readonly<Record<string, string>>;
  outcome?: DeveloperOutcome;
  readonly [developerSnapshotBrand]: true;
}>;

export type ReadDeveloperOwner = SignedReadRequestOwner;
export type ReadDeveloperSnapshot = DeveloperSnapshot<ReadDeveloperOwner>;
export type JobCreateDeveloperSnapshot = DeveloperSnapshot<"job-create">;
export type JobCancellationDeveloperSnapshot =
  DeveloperSnapshot<"job-cancellation">;
export type JobDescriptionUpdateDeveloperSnapshot =
  DeveloperSnapshot<"job-description-update">;
export type JobStateUpdateDeveloperSnapshot =
  DeveloperSnapshot<"job-state-update">;
export type JobDeletionDeveloperSnapshot = DeveloperSnapshot<"job-deletion">;
export type ReadFailureContext = Readonly<{
  snapshot: ReadDeveloperSnapshot;
  phase: "port" | "response-processing";
}>;

export function developerSnapshotFromSignedJsonMutation(
  result: Readonly<{ status: "success"; httpStatus: number }> | SignedJsonMutationFailure,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "success") return { outcome: { kind: "response", status: result.httpStatus } };
  const message = redactText(result.message, secrets);
  if (result.httpStatus !== undefined && result.evidence !== undefined) {
    return developerResponseOutcome(result.httpStatus, result.evidence, secrets,
      result.status === "unconfirmed" ? { certainty: "unconfirmed", message } : undefined);
  }
  if (result.httpStatus !== undefined) return { outcome: {
    kind: "response", status: result.httpStatus, summary: message, problemSource: "fallback",
    ...(result.status === "unconfirmed" ? { certainty: "unconfirmed" as const } : {})
  } };
  return { outcome: result.transportCause === undefined
    ? { kind: "client", cause: "port-failure", message }
    : { kind: "transport", cause: result.transportCause, message }
  };
}

export function developerSnapshotFromJobDescriptionUpdateResult(
  result: JobDescriptionUpdateResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "success") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  if (result.cause === "network-error" || result.cause === "timeout") {
    return {
      outcome: {
        kind: "transport",
        cause: result.cause,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.cause === "problem") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  if (!("httpStatus" in result)) {
    throw new Error("Description-update failure lost its HTTP status.");
  }
  return {
    outcome: {
      kind: "client",
      cause: "malformed-response",
      responseStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    }
  };
}

export function developerSnapshotFromJobStateUpdateResult(
  result: JobStateUpdateResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  switch (result.cause) {
    case "network-error":
    case "timeout":
      return {
        outcome: {
          kind: "transport",
          cause: result.cause,
          message: redactText(result.message, secrets)
        }
      };
    case "problem":
      return developerResponseOutcome(
        result.httpStatus,
        result,
        secrets,
        {
          certainty: "unconfirmed",
          message: redactText(result.message, secrets)
        }
      );
    case "response-too-large":
    case "malformed-success":
      return {
        outcome: {
          kind: "client",
          cause: result.cause === "response-too-large"
            ? "response-too-large"
            : "malformed-response",
          responseStatus: result.httpStatus,
          message: redactText(result.message, secrets)
        }
      };
  }
}

/** Preserves effect certainty while keeping provider refs out of diagnostics. */
export function developerSnapshotFromJobProviderSelectionUpdateResult(
  result: JobProviderSelectionUpdateResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  switch (result.cause) {
    case "network-error":
    case "timeout":
      return {
        outcome: {
          kind: "transport",
          cause: result.cause,
          message: redactText(result.message, secrets)
        }
      };
    case "problem":
      return developerResponseOutcome(
        result.httpStatus,
        result,
        secrets,
        {
          certainty: "unconfirmed",
          message: redactText(result.message, secrets)
        }
      );
    case "response-too-large":
    case "malformed-success":
      return {
        outcome: {
          kind: "client",
          cause: result.cause === "response-too-large"
            ? "response-too-large"
            : "malformed-response",
          responseStatus: result.httpStatus,
          message: redactText(result.message, secrets)
        }
      };
  }
}

export function developerRequestSnapshot<Owner extends SignedRequestOwner>({
  owner,
  method,
  url,
  headers,
  secrets = [],
  sensitiveQueryNames = []
}: {
  owner: Owner;
  method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
  url: string;
  headers: Record<string, string>;
  secrets?: readonly string[];
  sensitiveQueryNames?: readonly string[];
}): DeveloperSnapshot<Owner> {
  return Object.freeze({
    owner,
    method,
    url: developerSnapshotUrl(url, secrets, sensitiveQueryNames),
    headers: redactHeaderPreview(headers, secrets)
  } as DeveloperSnapshot<Owner>);
}

/** Snapshot nested evidence before request history retains it. */
export function freezeDeveloperSnapshot<Owner extends SignedRequestOwner>(
  snapshot: DeveloperSnapshot<Owner>
): DeveloperSnapshot<Owner> {
  const outcome = snapshot.outcome === undefined
    ? undefined
    : Object.freeze({
        ...snapshot.outcome,
        ...(snapshot.outcome.kind === "response" &&
            "contractIssues" in snapshot.outcome &&
            snapshot.outcome.contractIssues !== undefined
          ? { contractIssues: Object.freeze([...snapshot.outcome.contractIssues]) }
          : {})
      });
  return Object.freeze({
    ...snapshot,
    headers: Object.freeze({ ...snapshot.headers }),
    ...(outcome === undefined ? {} : { outcome })
  });
}

export function developerSnapshotFromReadFailure({
  snapshot: requestSnapshot,
  phase
}: ReadFailureContext): ReadDeveloperSnapshot {
  const portFailed = phase === "port";
  return {
    ...requestSnapshot,
    outcome: {
      kind: "client",
      cause: portFailed ? "port-failure" : "response-processing-failure",
      message: portFailed
        ? `The ${requestSnapshot.owner} port failed after signed request handoff.`
        : `The ${requestSnapshot.owner} response could not be processed.`
    }
  };
}

export function developerSnapshotFromResult(
  result:
    | AuthenticationVerificationResult
    | JobUploadSetReadResult
    | UploadReadResult
    | UploadListResult
    | ProjectUsageResult
    | ProjectListResult
    | AnalysisKindListResult
    | AnalysisProviderListResult
    | JobListResult
    | JobReadResult
    | JobProviderSelectionReadResult
    | JobExecutionAttemptListResult
    | JobAnalysisResultListResult
    | JobAnalysisResultReadResult,
  secrets: readonly string[] = []
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "network-error" || result.status === "timeout") {
    return {
      outcome: {
        kind: "transport",
        cause: result.status,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "response-processing-failure") {
    return {
      outcome: {
        kind: "client",
        cause: "response-processing-failure",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "malformed-response") {
    return {
      outcome: {
        kind: "client",
        cause: "malformed-response",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "response-too-large") {
    return {
      outcome: {
        kind: "client",
        cause: "response-too-large",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "malformed-success") {
    return {
      outcome: {
        kind: "client",
        cause: "malformed-response",
        responseStatus: result.httpStatus,
        message: redactText(problemSummary(result.problem), secrets)
      }
    };
  }
  if (result.status === "success") {
    return {
      outcome: { kind: "response", status: result.httpStatus }
    };
  }
  return developerResponseOutcome(result.httpStatus, result, secrets);
}

/** Keep submitted input out of retained evidence; the workflow owns provider feedback. */
export function developerSnapshotFromJobCreateResult(
  result: JobCreateResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerJobCreateResponseOutcome(result, secrets);
  }
  return developerSnapshotFromUnconfirmedJobCreateResult(result, secrets);
}

export function developerSnapshotFromReadUpdate(
  result:
    | JobUploadSetReadResult
    | UploadReadResult
    | UploadListResult
    | ProjectUsageResult
    | ProjectListResult
    | AnalysisKindListResult
    | AnalysisProviderListResult
    | JobListResult
    | JobReadResult
    | JobProviderSelectionReadResult
    | JobExecutionAttemptListResult
    | JobAnalysisResultListResult
    | JobAnalysisResultReadResult,
  rejection: ReadRejection | null,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (rejection === null) {
    return developerSnapshotFromResult(result, secrets);
  }
  if (result.status !== "success") {
    throw new Error(
      "Developer read rejection requires a successful API response."
    );
  }
  return {
    outcome: {
      kind: "client",
      cause: rejection.cause,
      responseStatus: rejection.responseStatus,
      message: redactText(rejection.message, secrets)
    }
  };
}

export function developerSnapshotFromJobCancellationResult(
  result: JobCancellationResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  if (!("httpStatus" in result)) {
    return {
      outcome: {
        kind: "transport",
        cause: result.cause,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.cause === "unconfirmed-response" &&
      result.problem !== undefined &&
      result.problemSource !== undefined) {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  return {
    outcome: {
      kind: "client",
      cause:
        result.cause === "response-too-large"
          ? "response-too-large"
          : result.cause === "malformed-success"
            ? "malformed-response"
            : "response-processing-failure",
      responseStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    }
  };
}

export function developerSnapshotFromJobDeletionResult(
  result: JobDeletionResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  if (!('httpStatus' in result)) {
    return {
      outcome: {
        kind: "transport",
        cause: result.cause,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.cause === "unconfirmed-response") {
    return developerResponseOutcome(result.httpStatus, result, secrets, {
      certainty: "unconfirmed",
      message: redactText(result.message, secrets)
    });
  }
  return {
    outcome: {
      kind: "client",
      cause: "malformed-response",
      responseStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    }
  };
}

export function developerSnapshotText(
  snapshot: DeveloperSnapshot | null
): string {
  if (snapshot === null) {
    return "No signed request details are retained in this tab.";
  }
  return JSON.stringify(snapshot, null, 2);
}

export function developerSnapshotHeading(snapshot: DeveloperSnapshot): string {
  const outcome = snapshot.outcome;
  const outcomeLabel = outcome === undefined
    ? "awaiting outcome"
    : outcome.kind === "response"
      ? `HTTP ${outcome.status}${"certainty" in outcome &&
          outcome.certainty === "unconfirmed"
          ? " · unconfirmed"
          : ""}`
      : outcome.cause;
  return `${snapshot.method} · ${snapshot.owner} · ${outcomeLabel}`;
}

function developerSnapshotFromUnconfirmedJobCreateResult(
  result: Extract<JobCreateResult, { status: "unconfirmed" }>,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  switch (result.cause) {
    case "timeout":
    case "network-error":
      return {
        outcome: {
          kind: "transport",
          cause: result.cause,
          message: result.cause === "timeout"
            ? "The Job-create response timed out."
            : "The Job-create network request failed."
        }
      };
    case "unconfirmed-response":
      return developerJobCreateResponseOutcome(result, secrets);
    case "response-too-large":
    case "malformed-success":
    case "response-processing-failure":
      return {
        outcome: {
          kind: "client",
          cause:
            result.cause === "response-too-large"
              ? "response-too-large"
              : result.cause === "malformed-success"
                ? "malformed-response"
                : "response-processing-failure",
          responseStatus: result.httpStatus,
          message: result.cause === "response-too-large"
            ? "The Job-create response exceeded the client limit."
            : result.cause === "malformed-success"
              ? "The Job-create success response did not match the API contract."
              : "The Job-create response could not be processed."
        }
      };
  }
}

function developerJobCreateResponseOutcome(
  response: Extract<
    JobCreateResult,
    { status: "rejected" } | { cause: "unconfirmed-response" }
  >,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  const { problem } = response;
  return {
    outcome: {
      kind: "response",
      status: response.httpStatus,
      summary: response.problemSource === "problem-json"
        ? problem.title
        : httpStatusLabel(response.httpStatus),
      problemSource: response.problemSource,
      ...(problem.requestId === undefined
        ? {}
        : { requestId: redactText(problem.requestId, secrets) }),
      ...(problem.code === undefined ? {} : { code: problem.code }),
      ...(problem.uploadRef === undefined ? {} : { uploadRef: redactText(problem.uploadRef, secrets) }),
      ...(response.contractIssues === undefined
        ? {}
        : { contractIssues: response.contractIssues })
    }
  };
}

function developerResponseOutcome(
  status: number,
  response: ProblemResponseEvidence,
  secrets: readonly string[],
  certainty: Readonly<{
    certainty: "unconfirmed";
    message: string;
  }> | undefined = undefined
): Pick<DeveloperSnapshot, "outcome"> {
  const { problem } = response;
  return {
    outcome: {
      kind: "response",
      status,
      summary: redactText(problemSummary(problem), secrets),
      problemSource: response.problemSource,
      ...(certainty === undefined ? {} : certainty),
      ...(problem.requestId === undefined
        ? {}
        : { requestId: redactText(problem.requestId, secrets) }),
      ...(problem.code === undefined
        ? {}
        : { code: problem.code }),
      ...(problem.uploadRef === undefined ? {} : { uploadRef: redactText(problem.uploadRef, secrets) }),
      ...(response.contractIssues === undefined
        ? {}
        : { contractIssues: response.contractIssues })
    }
  };
}
