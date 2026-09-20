import { StopOperationIcon } from "../../ui/OperationInterruptionButton";
import { SymbolButton } from "../../ui/SymbolButton";
import { useEffect, useRef, type ReactNode } from "react";
import { useFocusOwnership } from "../focus-ownership";

import { JobDeletionAction } from "./JobDeletionAction";
import {
  jobDeletionView,
  type JobDeletionBinding
} from "./job-deletion-view";

export function JobDeletionPanel(props: JobDeletionBinding) {
  const owner = useRef<HTMLDivElement>(null);
  const focusOwned = useFocusOwnership(owner, false);
  useEffect(() => {
    if (focusOwned.current && (props.state.status === "invalid" || props.state.status === "rejected")) {
      owner.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [props.state, focusOwned]);
  return <div ref={owner}><JobDeletionContent {...props} /></div>;
}

function JobDeletionContent({
  state,
  candidate,
  actions,
  blocked = false
}: JobDeletionBinding) {
  const model = jobDeletionView(state, candidate);
  if (model.kind === "hidden") return null;
  if (model.kind === "delete") {
    return (
      <div className="workflow-actions">
        <JobDeletionAction blocked={blocked} candidate={model.candidate} onDelete={actions.onDelete} />
      </div>
    );
  }
  if (model.kind === "preparing") {
    return (
      <DeletionAttempt>
        <p role="status">{model.message}</p>
        <SymbolButton
          label={model.actionLabel}
          symbol={<StopOperationIcon />}
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={() => actions.onCancelPreparation(model.attempt)}
        />
      </DeletionAttempt>
    );
  }
  if (model.kind === "running") {
    return (
      <DeletionAttempt>
        <p role="status">{model.message}</p>
        <SymbolButton
          label={model.actionLabel}
          symbol={<StopOperationIcon />}
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={() => actions.onStopWaiting(model.attempt)}
        />
      </DeletionAttempt>
    );
  }
  if (model.kind === "unconfirmed") {
    return (
      <DeletionAttempt>
        <p role="alert">{model.message}</p>
        <SymbolButton
          label={model.retryLabel}
          symbol="↻"
          className="primary-button"
          disabled={blocked}
          busy={false}
          onClick={() => actions.onRetry(model.attempt)}
        />
        <SymbolButton
          label={model.discardLabel}
          symbol="×"
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={() => actions.onDiscardRecovery(model.attempt)}
        />
      </DeletionAttempt>
    );
  }
  if (model.kind === "committed") return null;
  return (
    <DeletionAttempt>
      {model.candidate === undefined ? null : (
        <JobDeletionAction blocked={blocked} candidate={model.candidate} onDelete={actions.onDelete} />
      )}
    </DeletionAttempt>
  );
}

function DeletionAttempt({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className="job-lifecycle-group" aria-label="Job deletion">
      <div className="workflow-actions">{children}</div>
    </section>
  );
}
