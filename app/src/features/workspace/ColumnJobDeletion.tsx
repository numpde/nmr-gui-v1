import { SymbolButton } from "../../ui/SymbolButton";
import type { ReactNode } from "react";

import { JobDeletionAction } from "./JobDeletionAction";
import type {
  JobDeletionActions,
  JobDeletionView
} from "./job-deletion-view";
import { OperationInterruptionButton } from "../../ui/OperationInterruptionButton";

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
        candidate={blockedCandidate}
        onDelete={actions.onDelete}
        blocked
      />
    </ActionGroup>;
  }
  if (model.kind === "delete") {
    return <ActionGroup>
      <JobDeletionAction
        candidate={model.candidate}
        onDelete={actions.onDelete}
        blocked={blocked}
      />
    </ActionGroup>;
  }
  if (model.kind === "preparing") {
    return <ActionGroup>
      <OperationInterruptionButton
        label={model.actionLabel}
        onClick={() => actions.onCancelPreparation(model.attempt)}
      />
    </ActionGroup>;
  }
  if (model.kind === "running") {
    return <ActionGroup>
      <OperationInterruptionButton
        label={model.actionLabel}
        onClick={() => actions.onStopWaiting(model.attempt)}
      />
    </ActionGroup>;
  }
  if (model.kind === "unconfirmed") {
    return <ActionGroup alert={model.message}>
      <SymbolButton
        label={model.retryLabel}
        symbol="↻"
        disabled={blocked}
        busy={false}
        onClick={() => actions.onRetry(model.attempt)}
      />
      <SymbolButton
        label={model.discardLabel}
        symbol="×"
        disabled={false}
        busy={false}
        onClick={() => actions.onDiscardRecovery(model.attempt)}
      />
    </ActionGroup>;
  }
  if (model.kind === "committed") {
    return null;
  }
  return <ActionGroup>
    {model.candidate === undefined ? null : (
      <JobDeletionAction
        candidate={model.candidate}
        onDelete={actions.onDelete}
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
