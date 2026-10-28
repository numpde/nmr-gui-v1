import { PauseOperationIcon } from "../../ui/OperationInterruptionButton";
import type { ReactNode } from "react";

import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type {
  JobCancellationAttemptView,
  JobCancellationRetryBlockView,
  SelectedJobCancellationActionView
} from "./job-cancellation-panel-model";
import { SymbolButton } from "../../ui/SymbolButton";
import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { OperationInterruptionButton } from "../../ui/OperationInterruptionButton";
import { CREDENTIAL_MESSAGES } from "./credential-presentation";
import { JOB_CANCELLATION_LABELS } from "./job-cancellation-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";

type ColumnJobCancellationProps = JobCancellationPanelProps & Readonly<{
  showSelectedAction: boolean;
  blocked?: boolean;
}>;

/** Presents the shared cancellation workflow within the column layout. */
export function ColumnJobCancellation({
  model,
  actions,
  showSelectedAction,
  blocked = false
}: ColumnJobCancellationProps) {
  const selectedAction = showSelectedAction
    ? model.selectedAction
    : { kind: "hidden" as const };
  const confirming = model.cancellation.kind === "confirming"
    ? model.cancellation
    : null;
  const canBegin = selectedAction.kind === "begin";
  const preparing = model.cancellation.kind === "preparing"
    ? model.cancellation
    : null;
  const running = model.cancellation.kind === "running"
    ? model.cancellation
    : null;
  const busy = preparing !== null || running !== null;

  if (
    (selectedAction.kind === "hidden" || selectedAction.kind === "empty") &&
    (model.cancellation.kind === "idle" ||
      model.cancellation.kind === "committed")
  ) return null;

  return (
    <div className="column-job-cancellation">
      {canBegin || confirming !== null || busy ? (
        <div className="column-workspace__actions">
          {preparing !== null ? (
            <OperationInterruptionButton
              label={preparing.cancelLabel}
              onClick={actions.onCancelPreparation}
            />
          ) : running !== null ? (
            <OperationInterruptionButton
              label={ACTION_LABELS.stopWaiting}
              onClick={actions.onStopWaiting}
            />
          ) : (
            <ArmedDestructiveAction
              armed={confirming !== null}
              label={JOB_CANCELLATION_LABELS.cancel}
              confirmationLabel="Confirm Job cancellation"
              symbol={<CancelJobIcon />}
              blocked={blocked || (confirming !== null && !confirming.confirmationAllowed)}
              aria-describedby={confirming !== null && !confirming.confirmationAllowed
                ? "column-job-cancellation-confirmation-status"
                : undefined}
              onArm={actions.onBegin}
              onDisarm={actions.onKeep}
              onConfirm={actions.onConfirm}
            />
          )}
          {confirming !== null && !confirming.confirmationAllowed ? (
            <span
              className="column-workspace__state-label"
              id="column-job-cancellation-confirmation-status"
            >
              The job, selected credential, or API address changed. Press Escape or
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
        blocked={blocked}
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
        <SymbolButton
          label={JOB_CANCELLATION_LABELS.cancel}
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
    <SymbolButton
      label={JOB_CANCELLATION_LABELS.cancel}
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
  blocked,
  actions
}: Readonly<{
  view: JobCancellationAttemptView;
  blocked: boolean;
  actions: JobCancellationPanelProps["actions"];
}>) {
  switch (view.kind) {
    case "idle":
    case "confirming":
    case "preparing":
    case "running":
      return null;
    case "unconfirmed":
      return <ActionGroup alert={view.secondary.kind === "accept-observed"
        ? "This job is now cancelled. Clear the saved cancellation attempt, or retry only if you need the cancellation response."
        : view.message}>
        <SymbolButton
          label={view.retry.label}
          symbol="↻"
          aria-describedby={view.retry.kind === "blocked"
            ? "column-job-cancellation-retry-status"
            : undefined}
          disabled={false}
          busy={false}
          {...(blocked || view.retry.kind === "blocked" ? { blocked: true } : { onClick: actions.onRetry })}
        />
        <SymbolButton
          label={view.secondary.kind === "accept-observed"
            ? "Clear saved cancellation attempt"
            : JOB_CANCELLATION_LABELS.pauseRecovery}
          symbol={view.secondary.kind === "accept-observed" ? "✓" : <PauseOperationIcon />}
          disabled={false}
          busy={false}
          onClick={view.secondary.kind === "accept-observed"
            ? actions.onAcceptObservedCancellation
            : actions.onPauseRecovery}
        />
        {view.retry.kind === "blocked" ? (
          <RetryBlock view={view.retry.reason} />
        ) : null}
        {view.secondary.kind === "accept-observed" ? (
          <span className="column-workspace__action-message" role="status">
            Clearing the saved attempt does not change the cancelled job.
          </span>
        ) : null}
      </ActionGroup>;
    case "committed":
      return null;
    case "not-tracked":
      return <ActionGroup alert={view.message}>
        <SymbolButton
          label={JOB_CANCELLATION_LABELS.resumeRecovery}
          symbol="▶"
          aria-describedby={view.resume.kind === "blocked"
            ? "column-job-cancellation-resume-status"
            : undefined}
          disabled={false}
          busy={false}
          {...(view.resume.kind === "blocked" ? { blocked: true } : { onClick: actions.onResumeRecovery })}
        />
        <SymbolButton
          label={JOB_CANCELLATION_LABELS.discardRecovery}
          symbol="×"
          disabled={false}
          busy={false}
          onClick={actions.onDiscardRecovery}
        />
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
      return null;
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
      : `choose a credential matching ${view.restoreActorRef}`,
    view.addingUser ? "finish or cancel adding the credential" : null
  ].filter((requirement): requirement is string => requirement !== null);
  const last = requirements.pop();
  const joined = requirements.length === 0
    ? last
    : `${requirements.join(", ")} and ${last}`;
  return `Before resuming, ${joined}.`;
}

function ActionGroup({
  alert,
  children
}: Readonly<{
  alert?: string;
  children?: ReactNode;
}>) {
  return <div className="column-workspace__actions">
    {children}
    {alert === undefined ? null : (
      <span className="column-workspace__action-message" role="alert">
        {alert}
      </span>
    )}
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
      >{JOB_CANCELLATION_LABELS.restoreOrigin}{view.origin} before retrying.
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
      >{JOB_CANCELLATION_LABELS.restoreProject}{view.projectRef} before retrying.
      </span>;
    case "credential-import":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >{CREDENTIAL_MESSAGES.finishImportBeforeRetry}</span>;
    case "credential-not-ready":
      return <span
        className="column-workspace__state-label"
        id="column-job-cancellation-retry-status"
      >
        Restore the required signing credential before retrying.
      </span>;
  }
}
