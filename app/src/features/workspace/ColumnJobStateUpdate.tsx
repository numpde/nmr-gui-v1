import type {
  JobStateUpdateActions,
  JobStateUpdatePanelModel
} from "./job-state-update-panel-model";
import type { JobAdmissionState } from "../../api/job-state";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { StableButtonLabel } from "../../ui/StableButtonLabel";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";

export function ColumnJobStateUpdate({
  model,
  actions,
  manualReadStatus,
  retainedDesiredState
}: Readonly<{
  model: JobStateUpdatePanelModel;
  actions: JobStateUpdateActions;
  manualReadStatus: SelectedJobManualReadStatus;
  retainedDesiredState?: JobAdmissionState;
}>) {
  if (model.kind === "hidden") {
    return retainedDesiredState === undefined ? null : (
      <section
        className="column-job-state-update"
        aria-label="Job admission state"
      >
        <div className="column-workspace__actions">
          <AdmittedButton blocked>
            <JobStateActionLabel desiredState={retainedDesiredState} />
          </AdmittedButton>
        </div>
      </section>
    );
  }
  if (model.kind === "failed") {
    return <section
      className="column-job-state-update"
      aria-label="Job admission state"
    >
      <p role="alert">{model.recovery.message}</p>
      <div className="column-workspace__actions">
        <button type="button" onClick={() => actions.onDiscard(model.recovery)}>
          Dismiss
        </button>
      </div>
    </section>;
  }

  const desiredState = model.kind === "action"
    ? model.desiredState
    : model.kind === "unconfirmed"
      ? model.desiredState
      : model.operation.desiredState;
  const refreshCandidate = model.kind === "unconfirmed"
    ? model.refreshCandidate
    : undefined;
  const refreshAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: false,
    busy: false
  });
  return <section
    className="column-job-state-update"
    aria-label="Job admission state"
  >
    {desiredState === undefined ? null : (
      <div className="column-workspace__actions">
        {model.kind === "action" ? (
          <AdmittedButton
            blocked={false}
            onClick={() => actions.onUpdate(model.candidate)}
          >
            <JobStateActionLabel desiredState={desiredState} />
          </AdmittedButton>
        ) : model.kind === "unconfirmed" ? (
          <AdmittedButton
            blocked
            aria-describedby="column-job-state-update-unconfirmed"
          >
            <JobStateActionLabel desiredState={desiredState} />
          </AdmittedButton>
        ) : (
          <AdmittedButton busy blocked={false}>
            <JobStateActionLabel desiredState={desiredState} />
          </AdmittedButton>
        )}
      </div>
    )}
    {model.kind === "unconfirmed" ? <>
      <p id="column-job-state-update-unconfirmed" role="alert">
        {model.recovery.message}
      </p>
      <div className="column-workspace__actions">
        {refreshCandidate === undefined ? null : (
          <button
            type="button"
            disabled={refreshAction.blocked}
            aria-busy={refreshAction.busy}
            onClick={() => actions.onRefresh(refreshCandidate)}
          >
            Refresh Job
          </button>
        )}
        <button type="button" onClick={() => actions.onDiscard(model.recovery)}>
          Discard state-update recovery
        </button>
      </div>
    </> : null}
  </section>;
}

function JobStateActionLabel({
  desiredState
}: Readonly<{ desiredState: "open" | "closed" }>) {
  const label = jobStateActionLabel(desiredState);
  return <StableButtonLabel alternatives={[
    jobStateActionLabel(desiredState === "open" ? "closed" : "open")
  ]}>
    {label}
  </StableButtonLabel>;
}

function jobStateActionLabel(
  desiredState: JobAdmissionState
): "Pause Job" | "Resume Job" {
  return desiredState === "closed" ? "Pause Job" : "Resume Job";
}
