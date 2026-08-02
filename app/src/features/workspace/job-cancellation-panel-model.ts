import type { JobRef } from "../../api/job-ref";
import type {
  JobCancellationOperationRef
} from "../../api/job-cancellation-operation-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobCancellationActorMatches,
  jobCancellationAttempt,
  jobCancellationCanBeginConfirmation,
  jobCancellationIsRetry,
  jobCancellationLifecycleIsCancelled,
  type JobCancellationObservation,
  type JobCancellationRetryBlock,
  type JobCancellationState
} from "./job-cancellation-controller";
import type { SelectedJobState } from "./selected-job-state";

export type JobCancellationPanelModelInput = Readonly<{
  selectedJob: SelectedJobState;
  state: JobCancellationState;
  beginAvailable: boolean;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  observation: JobCancellationObservation | undefined;
  currentApiOrigin: string;
  currentPrincipalRef: PrincipalRef | null;
  credentialImportOpen: boolean;
}>;

export type SelectedJobCancellationActionView =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{ kind: "empty" }>
  | Readonly<{
      kind: "conflicted";
      alertMessage: string;
      statusMessage: string;
    }>
  | Readonly<{ kind: "begin" }>
  | Readonly<{ kind: "retained"; message: string }>
  | Readonly<{
      kind: "blocked-by-attempt";
      relatedJobRef: JobRef;
    }>
  | Readonly<{ kind: "blocked-by-credential-import"; message: string }>;

export type JobCancellationRetryBlockView =
  | Readonly<{ kind: "api-origin"; origin: string }>
  | Readonly<{ kind: "actor"; actorRef: PrincipalRef }>
  | Readonly<{ kind: "project"; projectRef: ProjectRef }>
  | Readonly<{ kind: "credential-import" }>
  | Readonly<{ kind: "credential-not-ready" }>;

export type JobCancellationRetryView =
  | Readonly<{
      kind: "ready";
      label: "Retry same cancellation" | "Retry to recover receipt";
    }>
  | Readonly<{
      kind: "blocked";
      label: "Retry same cancellation" | "Retry to recover receipt";
      reason: JobCancellationRetryBlockView;
    }>;

export type JobCancellationResumeView =
  | Readonly<{ kind: "ready" }>
  | Readonly<{
      kind: "blocked";
      restoreApiOrigin: string | null;
      restoreActorRef: PrincipalRef | null;
    }>;

export type JobCancellationReceiptView = Readonly<{
  actorRef: PrincipalRef;
  operationRef: JobCancellationOperationRef;
  requestFingerprint: string;
  cancelledAt: string;
  httpStatus: 200 | 201;
}>;

export type JobCancellationAttemptView =
  | Readonly<{ kind: "idle" }>
  | Readonly<{
      kind: "confirming";
      jobRef: JobRef;
      confirmationAllowed: boolean;
    }>
  | Readonly<{
      kind: "preparing";
      message: string;
      cancelLabel: "Cancel preparation" | "Cancel retry preparation";
    }>
  | Readonly<{ kind: "running"; message: "Cancelling job." }>
  | Readonly<{
      kind: "unconfirmed";
      message: string;
      retry: JobCancellationRetryView;
      secondary:
        | Readonly<{ kind: "pause" }>
        | Readonly<{
            kind: "discard-receipt";
            help: string;
          }>;
    }>
  | Readonly<{
      kind: "committed";
      receipt: JobCancellationReceiptView;
    }>
  | Readonly<{
      kind: "not-tracked";
      message: string;
      resume: JobCancellationResumeView;
    }>
  | Readonly<{ kind: "rejected" | "invalid"; message: string }>;

export type JobCancellationPanelModel = Readonly<{
  selectedAction: SelectedJobCancellationActionView;
  cancellation: JobCancellationAttemptView;
}>;

export function jobCancellationPanelModel(
  input: JobCancellationPanelModelInput
): JobCancellationPanelModel {
  return Object.freeze({
    selectedAction: selectedActionView(input),
    cancellation: cancellationView(input)
  });
}

function selectedActionView({
  selectedJob,
  state,
  beginAvailable,
  credentialImportOpen
}: JobCancellationPanelModelInput): SelectedJobCancellationActionView {
  if (selectedJob === undefined) return Object.freeze({ kind: "hidden" });
  if (selectedJob.observation === "conflicted") {
    return Object.freeze({
      kind: "conflicted",
      alertMessage:
        "This Job reference was returned with conflicting identity details. State-dependent actions remain unavailable; select another Job or refresh after the API data is corrected.",
      statusMessage:
        "Cancellation is unavailable while Job identity details conflict."
    });
  }
  if (beginAvailable) return Object.freeze({ kind: "begin" });
  if (
    selectedJob.snapshot.state === "submitted" &&
    selectedJob.observation !== "current"
  ) {
    return Object.freeze({
      kind: "retained",
      message: "Refresh jobs before cancelling from previously loaded data."
    });
  }
  const attempt = jobCancellationAttempt(state);
  if (
    selectedJob.snapshot.state === "submitted" &&
    attempt !== undefined &&
    !jobCancellationCanBeginConfirmation(state)
  ) {
    const targetsSelection =
      attempt.apiOrigin === selectedJob.target.scope.apiOrigin &&
      attempt.projectRef === selectedJob.target.scope.projectRef &&
      attempt.jobRef === selectedJob.target.selection;
    return targetsSelection
      ? Object.freeze({ kind: "empty" })
      : Object.freeze({
          kind: "blocked-by-attempt",
          relatedJobRef: attempt.jobRef
        });
  }
  if (selectedJob.snapshot.state === "submitted" && credentialImportOpen) {
    return Object.freeze({
      kind: "blocked-by-credential-import",
      message:
        "Finish or cancel credential replacement before cancelling this Job."
    });
  }
  return Object.freeze({ kind: "empty" });
}

function cancellationView(
  input: JobCancellationPanelModelInput
): JobCancellationAttemptView {
  const { state } = input;
  switch (state.status) {
    case "idle":
      return Object.freeze({ kind: "idle" });
    case "confirming":
      return Object.freeze({
        kind: "confirming",
        jobRef: state.intent.jobRef,
        confirmationAllowed: input.confirmationAllowed
      });
    case "preparing": {
      const retry = jobCancellationIsRetry(state);
      return Object.freeze({
        kind: "preparing",
        message: retry
          ? `Preparing retry for ${state.jobRef}.`
          : `Preparing cancellation for ${state.jobRef}.`,
        cancelLabel: retry
          ? "Cancel retry preparation"
          : "Cancel preparation"
      });
    }
    case "running":
      return Object.freeze({ kind: "running", message: "Cancelling job." });
    case "unconfirmed": {
      const receiptMissing = input.observation !== undefined &&
        jobCancellationLifecycleIsCancelled(state, input.observation);
      const label = receiptMissing
        ? "Retry to recover receipt"
        : "Retry same cancellation";
      return Object.freeze({
        kind: "unconfirmed",
        message: receiptMissing
          ? "The API reports this Job as cancelled, but no valid cancellation receipt is available. Retry the same cancellation to recover a receipt, or discard receipt recovery."
          : state.message,
        retry: retryView(label, input.retryBlock, state),
        secondary: receiptMissing
          ? Object.freeze({
              kind: "discard-receipt",
              help:
                "Discarding recovery clears the saved attempt. The Job remains cancelled."
            })
          : Object.freeze({ kind: "pause" })
      });
    }
    case "committed":
      return Object.freeze({
        kind: "committed",
        receipt: Object.freeze({
          actorRef: state.response.actorRef,
          operationRef: state.response.operationRef,
          requestFingerprint: state.response.requestFingerprint,
          cancelledAt: state.response.cancelledAt,
          httpStatus: state.httpStatus
        })
      });
    case "not-tracked": {
      const restoreApiOrigin = state.apiOrigin === input.currentApiOrigin
        ? null
        : state.apiOrigin;
      const restoreActorRef = jobCancellationActorMatches(
        state,
        input.currentPrincipalRef
      ) ? null : state.actorRef;
      const resume = restoreApiOrigin === null &&
          restoreActorRef === null &&
          !input.credentialImportOpen
        ? Object.freeze({ kind: "ready" } as const)
        : Object.freeze({
            kind: "blocked" as const,
            restoreApiOrigin,
            restoreActorRef
          });
      return Object.freeze({
        kind: "not-tracked",
        message: state.message,
        resume
      });
    }
    case "rejected":
    case "invalid":
      return Object.freeze({ kind: state.status, message: state.message });
  }
}

function retryView(
  label: "Retry same cancellation" | "Retry to recover receipt",
  block: JobCancellationRetryBlock | null,
  state: Extract<JobCancellationState, { status: "unconfirmed" }>
): JobCancellationRetryView {
  if (block === null) return Object.freeze({ kind: "ready", label });
  const reason: JobCancellationRetryBlockView = block === "api-origin"
    ? Object.freeze({ kind: "api-origin", origin: state.apiOrigin })
    : block === "actor"
      ? Object.freeze({ kind: "actor", actorRef: state.actorRef })
      : block === "project"
        ? Object.freeze({ kind: "project", projectRef: state.projectRef })
        : Object.freeze({ kind: block });
  return Object.freeze({ kind: "blocked", label, reason });
}
