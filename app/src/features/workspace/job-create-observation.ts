import {
  jobCreateAttemptOrigin,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "./job-create-workflow";
import type { PrincipalRef } from "../../api/principal-ref";

export type JobCreateObservationState =
  | { status: "idle" }
  | { status: "running"; attempt: PreparedJobCreateAttempt }
  | {
      status: "not-visible";
      attempt: PreparedJobCreateAttempt;
      httpStatus: 404;
      message: string;
    }
  | {
      status: "failure";
      attempt: PreparedJobCreateAttempt;
      message: string;
    };

export type JobCreateObservationDecision =
  | { status: "unavailable" }
  | {
      status: "blocked";
      reason: "api-origin" | "actor" | "credential-import" | "credential";
      attempt: PreparedJobCreateAttempt;
    }
  | { status: "ready"; attempt: PreparedJobCreateAttempt };

export function runningJobCreateObservation(
  attempt: PreparedJobCreateAttempt
): JobCreateObservationState {
  return { status: "running", attempt };
}

export function jobCreateObservationFromFailure(
  attempt: PreparedJobCreateAttempt,
  failure: Readonly<{ httpStatus?: number; message: string }>
): JobCreateObservationState {
  if (failure.httpStatus === 404) {
    return {
      status: "not-visible",
      attempt,
      httpStatus: failure.httpStatus,
      message:
        `No Job was found (${failure.httpStatus}). The submission response ` +
        "was interrupted, so the Job may still appear."
    };
  }
  if (failure.httpStatus === 403) {
    return {
      status: "failure",
      attempt,
      message:
        "The Job could not be checked (403). This credential is not " +
        "authorized to determine whether it exists."
    };
  }
  return { status: "failure", attempt, message: failure.message };
}

export function jobCreateObservationDecision(
  workflow: JobCreateWorkflow,
  context: Readonly<{
    apiOrigin: string;
    actorRef: PrincipalRef | null;
    credentialImportOpen: boolean;
    credentialReady: boolean;
  }>
): JobCreateObservationDecision {
  const attempt = jobCreateRecoveryAttempt(workflow);
  if (attempt === undefined) return { status: "unavailable" };
  const attemptOrigin = jobCreateAttemptOrigin(attempt.url);
  const reason =
    attemptOrigin === undefined || attemptOrigin !== context.apiOrigin
      ? "api-origin"
      : attempt.actorRef !== context.actorRef
        ? "actor"
        : context.credentialImportOpen
          ? "credential-import"
          : !context.credentialReady
            ? "credential"
            : null;
  return reason === null
    ? { status: "ready", attempt }
    : { status: "blocked", reason, attempt };
}

export function jobCreateRecoveryAttempt(
  workflow: JobCreateWorkflow
): PreparedJobCreateAttempt | undefined {
  return workflow.tag === "unconfirmed" || workflow.tag === "not-tracked"
    ? workflow.attempt
    : undefined;
}

export function jobCreateOwnsRecoveryAttempt(
  workflow: JobCreateWorkflow,
  attempt: PreparedJobCreateAttempt
): boolean {
  const current = jobCreateRecoveryAttempt(workflow);
  return current !== undefined && samePreparedJobCreateAttempt(current, attempt);
}

export function admitJobCreateObservation(
  workflow: JobCreateWorkflow,
  observation: JobCreateObservationState
): JobCreateObservationState {
  return observation.status === "idle" ||
    jobCreateOwnsRecoveryAttempt(workflow, observation.attempt)
    ? observation
    : { status: "idle" };
}

export function samePreparedJobCreateAttempt(
  left: PreparedJobCreateAttempt,
  right: PreparedJobCreateAttempt
): boolean {
  return (
    left.actorRef === right.actorRef &&
    left.projectRef === right.projectRef &&
    left.url === right.url &&
    left.body === right.body
  );
}

export function jobCreateObservationBlockedMessage(
  decision: Extract<JobCreateObservationDecision, { status: "blocked" }>
): string {
  switch (decision.reason) {
    case "api-origin":
      return jobCreateAttemptOrigin(decision.attempt.url) === undefined
        ? "This preserved submission has invalid API-origin information. Start a different submission."
        : `Restore ${jobCreateAttemptOrigin(decision.attempt.url) ?? "the preserved API origin"} to check whether the Job was created.`;
    case "actor":
      return `Import a credential for ${decision.attempt.actorRef} to check whether the Job was created.`;
    case "credential-import":
      return "Finish or cancel credential replacement before checking whether the Job was created.";
    case "credential":
      return "Wait for the signing credential to become ready before checking whether the Job was created.";
  }
}
