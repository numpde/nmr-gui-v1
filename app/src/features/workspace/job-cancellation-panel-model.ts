import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import { jobStateCanBeCancelled } from "../../api/job-state";
import {
  jobCancellationActorMatches,
  jobCancellationAttempt,
  jobCancellationCanBeginConfirmation,
  jobCancellationIsRetry,
  jobCancellationLifecycleIsCancelled,
  type JobCancellationObservation,
  type JobCancellationRetryBlock,
  type JobCancellationState
} from "./job-cancellation-state";
import type { SelectedJobState } from "./selected-job-state";
import { stateLabel } from "../../ui/state-display";
import { ACTION_LABELS } from "../../ui/action-presentation";

export type JobCancellationPanelModelInput = Readonly<{
  selectedJob: SelectedJobState;
  state: JobCancellationState;
  beginAvailable: boolean;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  observation: JobCancellationObservation | undefined;
  currentApiOrigin: string;
  currentPrincipalRef: PrincipalRef | null;
  credentialImportRunning: boolean;
}>;

export type SelectedJobCancellationActionView =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "conflicted"; alertMessage: string; statusMessage: string }>
  | Readonly<{ kind: "begin" }>
  | Readonly<{ kind: "retained"; message: string }>
  | Readonly<{ kind: "blocked-by-attempt"; relatedJobRef: JobRef }>
  | Readonly<{ kind: "blocked-by-credential-import"; message: string }>;

export type JobCancellationRetryBlockView =
  | Readonly<{ kind: "api-origin"; origin: string }>
  | Readonly<{ kind: "actor"; actorRef: PrincipalRef }>
  | Readonly<{ kind: "project"; projectRef: ProjectRef }>
  | Readonly<{ kind: "credential-import" }>
  | Readonly<{ kind: "credential-not-ready" }>;

export type JobCancellationRetryView =
  | Readonly<{ kind: "ready"; label: string }>
  | Readonly<{
      kind: "blocked";
      label: string;
      reason: JobCancellationRetryBlockView;
    }>;

export type JobCancellationResumeView =
  | Readonly<{ kind: "ready" }>
  | Readonly<{
      kind: "blocked";
      restoreApiOrigin: string | null;
      restoreActorRef: PrincipalRef | null;
      addingUser: boolean;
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
      cancelLabel: string;
    }>
  | Readonly<{ kind: "running"; message: string }>
  | Readonly<{
      kind: "unconfirmed";
      message: string;
      retry: JobCancellationRetryView;
      secondary:
        | Readonly<{ kind: "pause" }>
        | Readonly<{ kind: "accept-observed"; help: string }>;
    }>
  | Readonly<{
      kind: "committed";
      jobRef: JobRef;
      state: string;
      httpStatus: 200;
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
  credentialImportRunning
}: JobCancellationPanelModelInput): SelectedJobCancellationActionView {
  if (selectedJob === undefined) return Object.freeze({ kind: "hidden" });
  if (selectedJob.observation === "conflicted") {
    return Object.freeze({
      kind: "conflicted",
      /**
       * @displayWhen The selected Job snapshot has conflicting identity details.
       * @evidence The observation is conflicted; no single admitted Job identity supports state-dependent commands.
       */
      alertMessage:
        "The API returned inconsistent details for this Job. Cancellation is unavailable. Refresh the Jobs list or choose another Job. If the details still disagree, contact the service operator.",
      statusMessage:
        "Cancellation is unavailable while Job identity details conflict."
    });
  }
  if (beginAvailable) return Object.freeze({ kind: "begin" });
  if (
    jobStateCanBeCancelled(selectedJob.snapshot.state) &&
    selectedJob.observation !== "current"
  ) {
    return Object.freeze({
      kind: "retained",
      message: "These Job details are from an earlier read. Refresh Jobs before cancelling this Job."
    });
  }
  const attempt = jobCancellationAttempt(state);
  if (
    jobStateCanBeCancelled(selectedJob.snapshot.state) &&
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
  if (jobStateCanBeCancelled(selectedJob.snapshot.state) && credentialImportRunning) {
    return Object.freeze({
      kind: "blocked-by-credential-import",
      message:
        "Finish or cancel adding the credential before cancelling this Job."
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
          ? ACTION_LABELS.cancelRetryPreparation
          : ACTION_LABELS.cancelPreparation
      });
    }
    case "running":
      return Object.freeze({ kind: "running", message: "Cancelling job." });
    case "unconfirmed": {
      const observedCancelled = input.observation !== undefined &&
        jobCancellationLifecycleIsCancelled(state, input.observation);
      return Object.freeze({
        kind: "unconfirmed",
        /**
         * @displayWhen An unconfirmed cancellation has a matching cancelled Job observation.
         * @evidence Readback establishes the current state; accepting clears local recovery, and retry sends a fresh cancellation request.
         */
        message: observedCancelled
          ? "The Job is already cancelled. Accept its current state to finish recovery. Retrying asks the API to confirm cancellation again."
          : state.message,
        retry: retryView(input.retryBlock, state),
        secondary: observedCancelled
          ? Object.freeze({
              kind: "accept-observed" as const,
              help:
                "Accepting the observation clears the saved retry attempt. The Job remains cancelled."
            })
          : Object.freeze({ kind: "pause" as const })
      });
    }
    case "committed":
      return Object.freeze({
        kind: "committed",
        jobRef: state.response.job.jobRef,
        state: stateLabel(state.response.job.state),
        httpStatus: state.httpStatus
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
          !input.credentialImportRunning
        ? Object.freeze({ kind: "ready" } as const)
        : Object.freeze({
            kind: "blocked" as const,
            restoreApiOrigin,
            restoreActorRef,
            addingUser: input.credentialImportRunning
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
  block: JobCancellationRetryBlock | null,
  state: Extract<JobCancellationState, { status: "unconfirmed" }>
): JobCancellationRetryView {
  const label = "Retry same cancellation" as const;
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
