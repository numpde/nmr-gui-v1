import type {
  JobStateUpdateActions,
  JobStateUpdatePanelModel
} from "./job-state-update-panel-model";
import type { JobAdmissionState } from "../../api/job-state";
import { SymbolButton } from "../../ui/SymbolButton";
import { jobStateDisplay } from "../job-details/job-state-display";
import { StatusMark } from "../../ui/StatusDisplay";
import { JOB_LABELS } from "./job-presentation";

export function ColumnJobStateUpdate({
  model,
  actions,
  blocked = false,
  inputIsLoading,
  retainedDesiredState
}: Readonly<{
  model: JobStateUpdatePanelModel;
  blocked?: boolean;
  actions: JobStateUpdateActions;
  inputIsLoading: boolean;
  retainedDesiredState?: JobAdmissionState;
}>) {
  if (model.kind === "hidden") {
    return retainedDesiredState === undefined ? null : (
      <section
        className="column-job-state-update"
        aria-label={JOB_LABELS.admissionState}
      >
        <div className="column-workspace__actions">
          <JobStateActionButton
            desiredState={retainedDesiredState}
            blocked
          />
        </div>
      </section>
    );
  }
  if (model.kind === "failed") {
    const candidate = model.candidate;
    const desiredState = model.desiredState;
    return candidate === undefined || desiredState === undefined
      ? null
      : <section
      className="column-job-state-update"
      aria-label={JOB_LABELS.admissionState}
    >
      <div className="column-workspace__actions">
        <JobStateActionButton
          desiredState={desiredState}
          blocked={blocked}
          onClick={() => actions.onUpdate(candidate)}
        />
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
  return <section
    className="column-job-state-update"
    aria-label={JOB_LABELS.admissionState}
  >
    {desiredState === undefined ? null : (
      <div className="column-workspace__actions">
        {model.kind === "action" ? (
          <JobStateActionButton
            desiredState={desiredState}
            blocked={blocked}
          onClick={() => actions.onUpdate(model.candidate)}
          />
        ) : model.kind === "unconfirmed" ? (
          <JobStateActionButton
            desiredState={desiredState}
            blocked
            aria-describedby="column-job-state-update-unconfirmed"
          />
        ) : (
          <JobStateActionButton desiredState={desiredState} busy />
        )}
      </div>
    )}
    {model.kind === "unconfirmed" ? <>
      <p id="column-job-state-update-unconfirmed" role="alert">
        {refreshCandidate === undefined
          ? "The job state may already have changed. Select the affected job, then refresh it before changing its state again."
          : "The job state may already have changed. Refresh this job before changing its state again."}
      </p>
      <div className="column-workspace__actions">
        {refreshCandidate === undefined ? null : (
          <SymbolButton
            label={JOB_LABELS.refresh}
            symbol="↻"
            disabled={inputIsLoading}
            aria-busy={inputIsLoading}
            busy={false}
            onClick={() => actions.onRefresh(refreshCandidate)}
          />
        )}
        <SymbolButton
          label="Forget unresolved Job state change"
          symbol="×"
          disabled={false}
          busy={false}
          onClick={() => actions.onDiscard(model.recovery)}
        />
      </div>
    </> : null}
  </section>;
}

function JobStateActionButton({
  desiredState,
  blocked = false,
  busy = false,
  onClick,
  "aria-describedby": ariaDescribedBy
}: Readonly<{
  desiredState: "open" | "closed";
  blocked?: boolean;
  busy?: boolean;
  onClick?: () => void;
  "aria-describedby"?: string;
}>) {
  const shared = {
    label: jobStateActionLabel(desiredState),
    symbol: <StatusMark kind={jobStateDisplay(desiredState).mark} />,
    disabled: false,
    ...(ariaDescribedBy === undefined
      ? {}
      : { "aria-describedby": ariaDescribedBy })
  } as const;
  const admission = blocked
    ? { blocked: true, busy } as const
    : onClick === undefined
      ? { busy: true } as const
      : { busy, onClick } as const;
  return <SymbolButton {...shared} {...admission} />;
}

function jobStateActionLabel(
  desiredState: JobAdmissionState
): string {
  return desiredState === "closed" ? "Pause Job" : "Resume Job";
}
