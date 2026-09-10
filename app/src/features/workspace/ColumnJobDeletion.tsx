import type { ReactNode } from "react";

import { JobDeletionAction } from "./JobDeletionAction";
import type {
  JobDeletionActions,
  JobDeletionView
} from "./job-deletion-view";
import { ColumnOperationInterruptionButton } from "./ColumnOperationInterruptionButton";

export function ColumnJobDeletion({
  model,
  actions,
  blocked = false,
  blockedCandidate
}: Readonly<{
  model: JobDeletionView;
  blocked?: boolean;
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
        blocked={blocked}
      />
    </ActionGroup>;
  }
  if (model.kind === "preparing") {
    return <ActionGroup>
      <ColumnOperationInterruptionButton
        label={model.actionLabel}
        onClick={() => actions.onCancelPreparation(model.attempt)}
      />
    </ActionGroup>;
  }
  if (model.kind === "running") {
    return <ActionGroup>
      <ColumnOperationInterruptionButton
        label={model.actionLabel}
        onClick={() => actions.onStopWaiting(model.attempt)}
      />
    </ActionGroup>;
  }
  if (model.kind === "unconfirmed") {
    return <ActionGroup alert={model.attempt.message}>
      <button type="button" disabled={blocked} onClick={() => actions.onRetry(model.attempt)}>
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
  return <ActionGroup>
    {model.candidate === undefined ? null : (
      <JobDeletionAction
        compact
        candidate={model.candidate}
        onDelete={actions.onDelete}
        reserveLabelWidth
        blocked={blocked}
      />
    )}
  </ActionGroup>;
}

function ActionGroup({
  alert,
  children
}: Readonly<{
  alert?: string;
  children?: ReactNode;
}>) {
  return <div className="column-job-deletion">
    <div className="column-workspace__actions">
      {children}
      {alert === undefined ? null : (
        <span className="column-workspace__action-message" role="alert">
          {alert}
        </span>
      )}
    </div>
  </div>;
}
