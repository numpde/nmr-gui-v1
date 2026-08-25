import type { ReactNode } from "react";

import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type {
  JobCancellationAttemptView,
  JobCancellationRetryBlockView,
  SelectedJobCancellationActionView
} from "./job-cancellation-panel-model";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { ColumnSymbolButton } from "./ColumnSymbolButton";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";

type ColumnJobCancellationProps = JobCancellationPanelProps & Readonly<{
  showSelectedAction: boolean;
}>;

/** Presents the shared cancellation workflow within the column layout. */
export function ColumnJobCancellation({
  model,
  actions,
  showSelectedAction
}: ColumnJobCancellationProps) {
  const selectedAction = showSelectedAction
    ? model.selectedAction
    : { kind: "hidden" as const };
  const confirming = model.cancellation.kind === "confirming"
    ? model.cancellation
    : null;
  const canBegin = selectedAction.kind === "begin";

  if (
    (selectedAction.kind === "hidden" || selectedAction.kind === "empty") &&
    (model.cancellation.kind === "idle" ||
      model.cancellation.kind === "committed")
  ) return null;

  return (
    <div className="column-job-cancellation">
      {canBegin || confirming !== null ? (
        <div className="column-workspace__actions">
          <ColumnArmedSymbolButton
            armed={confirming !== null}
            label="Cancel Job"
            confirmationLabel="Confirm Job cancellation"
            symbol={<CancelJobIcon />}
            blocked={confirming !== null && !confirming.confirmationAllowed}
            aria-describedby={confirming !== null && !confirming.confirmationAllowed
              ? "column-job-cancellation-confirmation-status"
              : undefined}
            onArm={actions.onBegin}
            onDisarm={actions.onKeep}
            onConfirm={actions.onConfirm}
          />
          {confirming !== null && !confirming.confirmationAllowed ? (
            <span
              className="column-workspace__state-label"
              id="column-job-cancellation-confirmation-status"
            >
              The job, selected user, or API address changed. Press Escape or
              click elsewhere, then try again.
            </span>
          ) : null}
        </div>
      ) : (
        <SelectedAction view={selectedAction} />
      )}
      <CancellationAttempt
        view={model.cancellation}
        actions={actions}
      />
    </div>
  );
}

function SelectedAction({
  view
}: Readonly<{ view: SelectedJobCancellationActionView }>) {
  switch (view.kind) {
    case "conflicted":
      return <div className="column-workspace__actions">
        <ColumnSymbolButton
          label="Cancel Job"
          symbol={<CancelJobIcon />}
          busy={false}
          disabled={false}
          blocked
          aria-describedby="column-job-cancellation-conflict"
        />
        <span id="column-job-cancellation-conflict" role="alert">
          {view.alertMessage}
        </span>
      </div>;
    case "retained":
      return <UnavailableCancellationAction message={view.message} />;
    case "blocked-by-credential-import":
      return <UnavailableCancellationAction message={view.message} />;
    case "blocked-by-attempt":
      return <UnavailableCancellationAction
        message={`Finish or discard the pending cancellation for ${view.relatedJobRef} first.`}
      />;
    case "hidden":
    case "empty":
    case "begin":
      return null;
  }
}

function UnavailableCancellationAction({
  message
}: Readonly<{ message: string }>) {
  return <div className="column-workspace__actions">
    <ColumnSymbolButton
      label="Cancel Job"
      symbol={<CancelJobIcon />}
      busy={false}
      disabled={false}
      blocked
      aria-describedby="column-job-cancellation-unavailable"
    />
    <span
      className="column-workspace__state-label"
      id="column-job-cancellation-unavailable"
    >{message}</span>
  </div>;
}

function CancelJobIcon() {
  return <svg viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="8" />
    <path d="m9 9 6 6M15 9l-6 6" />
  </svg>;
}

function CancellationAttempt({
  view,
  actions
}: Readonly<{
  view: JobCancellationAttemptView;
  actions: JobCancellationPanelProps["actions"];
}>) {
  switch (view.kind) {
    case "idle":
    case "confirming":
      return null;
    case "preparing":
      return <ActionGroup status={view.message}>
        <button type="button" onClick={actions.onCancelPreparation}>
          {view.cancelLabel}
        </button>
      </ActionGroup>;
    case "running":
      return <ActionGroup status={view.message}>
        <button type="button" onClick={actions.onStopWaiting}>
          Stop waiting
        </button>
      </ActionGroup>;
    case "unconfirmed":
      return <ActionGroup alert={view.secondary.kind === "accept-observed"
        ? "This job is now cancelled. Clear the saved cancellation attempt, or retry only if you need the cancellation response."
        : view.message}>
        <AdmittedButton
          blocked={view.retry.kind === "blocked"}
          aria-describedby={view.retry.kind === "blocked"
            ? "column-job-cancellation-retry-status"
            : undefined}
          onClick={actions.onRetry}
        >
          {view.retry.label}
        </AdmittedButton>
        <button
          type="button"
          onClick={view.secondary.kind === "accept-observed"
            ? actions.onAcceptObservedCancellation
            : actions.onPauseRecovery}
        >
          {view.secondary.kind === "accept-observed"
            ? "Clear saved cancellation attempt"
            : "Pause cancellation recovery"}
        </button>
        {view.retry.kind === "blocked" ? (
          <RetryBlock view={view.retry.reason} />
        ) : null}
        {view.secondary.kind === "accept-observed" ? (
          <span role="status">
            Clearing the saved attempt does not change the cancelled job.
          </span>
        ) : null}
      </ActionGroup>;
    case "committed":
      return null;
    case "not-tracked":
      return <ActionGroup alert={view.message}>
        <AdmittedButton
          blocked={view.resume.kind === "blocked"}
          aria-describedby={view.resume.kind === "blocked"
            ? "column-job-cancellation-resume-status"
            : undefined}
          onClick={actions.onResumeRecovery}
        >
          Resume cancellation recovery
        </AdmittedButton>
        <button type="button" onClick={actions.onDiscardRecovery}>
          Discard cancellation recovery
        </button>
        {view.resume.kind === "blocked" ? (
          <span
            className="column-workspace__state-label"
            id="column-job-cancellation-resume-status"
          >
            {cancellationResumeBlockMessage(view.resume)}
          </span>
        ) : null}
      </ActionGroup>;
    case "rejected":
    case "invalid":
      return <ActionGroup alert={view.message} />;
  }
}

function cancellationResumeBlockMessage(
  view: Extract<JobCancellationAttemptView, { kind: "not-tracked" }>["resume"]
): string {
  if (view.kind === "ready") return "";
  const requirements = [
    view.restoreApiOrigin === null
      ? null
      : `restore API origin ${view.restoreApiOrigin}`,
    view.restoreActorRef === null
      ? null
      : `select or add ${view.restoreActorRef}`,
    view.addingUser ? "finish or cancel adding the user" : null
  ].filter((requirement): requirement is string => requirement !== null);
  const last = requirements.pop();
  const joined = requirements.length === 0
    ? last
    : `${requirements.join(", ")} and ${last}`;
  return `Before resuming, ${joined}.`;
}

function ActionGroup({
  status,
  alert,
  children
}: Readonly<{
  status?: string;
  alert?: string;
  children?: ReactNode;
}>) {
  return <div className="column-workspace__actions">
    {children}
    {status === undefined ? null : <span role="status">{status}</span>}
    {alert === undefined ? null : <span role="alert">{alert}</span>}
  </div>;
}

function RetryBlock({
  view
}: Readonly<{ view: JobCancellationRetryBlockView }>) {
  switch (view.kind) {
    case "api-origin":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Restore API origin {view.origin} before retrying.
      </span>;
    case "actor":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Select or add {view.actorRef} before retrying.
      </span>;
    case "project":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Restore Project {view.projectRef} before retrying.
      </span>;
    case "credential-import":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Finish or cancel adding the user before retrying.
      </span>;
    case "credential-not-ready":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Restore the required signing credential before retrying.
      </span>;
  }
}
