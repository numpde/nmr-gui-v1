import type {
  JobCreateWorkflow,
  PreparedJobCreateAttempt
} from "./job-create-workflow";

export type JobCreateObservationState =
  | { status: "idle" }
  | { status: "running"; attempt: PreparedJobCreateAttempt }
  | {
      status: "not-visible";
      attempt: PreparedJobCreateAttempt;
      httpStatus: 403 | 404;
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
  if (failure.httpStatus === 403 || failure.httpStatus === 404) {
    return {
      status: "not-visible",
      attempt,
      httpStatus: failure.httpStatus,
      message:
        `No Job is visible for this reference (${failure.httpStatus}). ` +
        "That does not confirm whether the submission was accepted."
    };
  }
  return { status: "failure", attempt, message: failure.message };
}

export function jobCreateObservationDecision(
  workflow: JobCreateWorkflow,
  context: Readonly<{
    apiOrigin: string;
    actorRef: string | null;
    credentialImportOpen: boolean;
    credentialReady: boolean;
  }>
): JobCreateObservationDecision {
  const attempt = jobCreateRecoveryAttempt(workflow);
  if (attempt === undefined) return { status: "unavailable" };
  const reason =
    new URL(attempt.url).origin !== context.apiOrigin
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
      return `Restore ${new URL(decision.attempt.url).origin} to check this Job reference.`;
    case "actor":
      return `Import a credential for ${decision.attempt.actorRef} to check this Job reference.`;
    case "credential-import":
      return "Finish or cancel credential replacement before checking this Job reference.";
    case "credential":
      return "Wait for the signing credential to become ready before checking this Job reference.";
  }
}
