import type { ReactNode } from "react";

import { JobDeletionAction } from "./JobDeletionAction";
import type {
  JobDeletionActions,
  JobDeletionView
} from "./job-deletion-view";

export function ColumnJobDeletion({
  model,
  actions,
  blockedCandidate
}: Readonly<{
  model: JobDeletionView;
  actions: JobDeletionActions;
  blockedCandidate?: Extract<JobDeletionView, { kind: "delete" }>["candidate"];
}>) {
  if (model.kind === "hidden") {
    return blockedCandidate === undefined ? null : <ActionGroup>
      <JobDeletionAction
        compact
        candidate={blockedCandidate}
        onDelete={actions.onDelete}
        blocked
        reserveLabelWidth
      />
    </ActionGroup>;
  }
  if (model.kind === "delete") {
    return <ActionGroup>
      <JobDeletionAction
        compact
        candidate={model.candidate}
        onDelete={actions.onDelete}
        reserveLabelWidth
      />
    </ActionGroup>;
  }
  if (model.kind === "preparing") {
    return <ActionGroup status={model.message}>
      <button
        type="button"
        onClick={() => actions.onCancelPreparation(model.attempt)}
      >{model.actionLabel}</button>
    </ActionGroup>;
  }
  if (model.kind === "running") {
    return <ActionGroup status={model.message}>
      <button
        type="button"
        onClick={() => actions.onStopWaiting(model.attempt)}
      >{model.actionLabel}</button>
    </ActionGroup>;
  }
  if (model.kind === "unconfirmed") {
    return <ActionGroup alert={model.attempt.message}>
      <button type="button" onClick={() => actions.onRetry(model.attempt)}>
        {model.retryLabel}
      </button>
      <button
        type="button"
        onClick={() => actions.onDiscardRecovery(model.attempt)}
      >{model.discardLabel}</button>
    </ActionGroup>;
  }
  if (model.kind === "committed") {
    return null;
  }
  return <ActionGroup alert={model.message}>
    {model.candidate === undefined ? null : (
      <JobDeletionAction
        compact
        candidate={model.candidate}
        onDelete={actions.onDelete}
        reserveLabelWidth
      />
    )}
  </ActionGroup>;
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
  return <div className="column-job-deletion">
    <div className="column-workspace__actions">
      {children}
      {status === undefined ? null : <span role="status">{status}</span>}
      {alert === undefined ? null : <span role="alert">{alert}</span>}
    </div>
  </div>;
}
