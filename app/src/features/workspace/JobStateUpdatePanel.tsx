import type { JobAdmissionState } from "../../api/job-state";
import { useEffect, useRef, type ReactNode } from "react";
import { useFocusOwnership } from "../focus-ownership";
import type { JobStateUpdateBinding } from "./job-state-update-panel-model";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus } from "./workspace-view";

export type JobStateUpdatePanelProps = Pick<
  JobStateUpdateBinding,
  "model" | "actions" | "blocked"
> & Readonly<{
  manualReadStatus: SelectedJobManualReadStatus;
}>;

export function JobStateUpdatePanel(props: JobStateUpdatePanelProps) {
  const owner = useRef<HTMLDivElement>(null);
  const focusOwned = useFocusOwnership(owner, false);
  useEffect(() => {
    if (props.model.kind === "failed" && focusOwned.current) {
      owner.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [props.model.kind, focusOwned]);
  return <div ref={owner}><JobStateUpdateContent {...props} /></div>;
}

function JobStateUpdateContent({
  model,
  actions,
  manualReadStatus,
  blocked = false
}: JobStateUpdatePanelProps) {
  if (model.kind === "preparing") {
    return <StateUpdateGroup
      status={`Preparing to ${verb(model.operation.desiredState)} the Job.`}
    >
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onCancelPreparation(model.operation)}
      >
        Cancel preparation
      </button>
    </StateUpdateGroup>;
  }
  if (model.kind === "running") {
    return <StateUpdateGroup
      status={`Waiting for the Job to ${verb(model.operation.desiredState)}.`}
    >
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onStopWaiting(model.operation)}
      >
        Stop waiting
      </button>
    </StateUpdateGroup>;
  }
  if (model.kind === "unconfirmed") {
    const refreshCandidate = model.refreshCandidate;
    const refreshAction = selectedJobManualReadAction(manualReadStatus, {
      blocked: false,
      busy: false
    });
    return <StateUpdateGroup alert={model.recovery.message}>
      {refreshCandidate === undefined ? null : (
        <button
          type="button"
          className="primary-button"
          disabled={refreshAction.blocked}
          aria-busy={refreshAction.busy}
          onClick={() => actions.onRefresh(refreshCandidate)}
        >
          Refresh Job
        </button>
      )}
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onDiscard(model.recovery)}
      >
        Discard state-update recovery
      </button>
    </StateUpdateGroup>;
  }
  if (model.kind !== "action" && model.kind !== "failed") return null;
  const { candidate, desiredState } = model;
  if (candidate === undefined || desiredState === undefined) return null;
  return <div className="workflow-actions">
    <button
      type="button"
      className="secondary-button"
      disabled={blocked}
      onClick={() => actions.onUpdate(candidate)}
    >
      {actionLabel(desiredState)}
    </button>
  </div>;
}

function StateUpdateGroup({
  status,
  alert,
  children
}: Readonly<{
  status?: string;
  alert?: string;
  children: ReactNode;
}>) {
  return <section className="job-lifecycle-group" aria-label="Job admission state">
    {status === undefined ? null : <p role="status">{status}</p>}
    {alert === undefined ? null : <p role="alert">{alert}</p>}
    <div className="workflow-actions">{children}</div>
  </section>;
}

function actionLabel(state: JobAdmissionState): "Close Job" | "Reopen Job" {
  return state === "closed" ? "Close Job" : "Reopen Job";
}

function verb(state: JobAdmissionState): "close" | "reopen" {
  return state === "closed" ? "close" : "reopen";
}
