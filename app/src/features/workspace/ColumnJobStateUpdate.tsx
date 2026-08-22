import type {
  JobStateUpdateActions,
  JobStateUpdatePanelModel
} from "./job-state-update-panel-model";
import { columnJobStateActionLabel } from "./column-job-state-display";

export function ColumnJobStateUpdate({
  model,
  showSelectedAction,
  actions
}: Readonly<{
  model: JobStateUpdatePanelModel;
  showSelectedAction: boolean;
  actions: JobStateUpdateActions;
}>) {
  if (!columnJobStateUpdateIsVisible(model, showSelectedAction)) return null;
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
  const pending = model.kind === "preparing" || model.kind === "running";
  const disabled = pending || model.kind === "unconfirmed";
  const refreshCandidate = model.kind === "unconfirmed"
    ? model.refreshCandidate
    : undefined;
  return <section
    className="column-job-state-update"
    aria-label="Job admission state"
  >
    {desiredState === undefined ? null : (
      <div className="column-workspace__actions">
        <button
          type="button"
          disabled={disabled}
          aria-busy={pending}
          onClick={model.kind === "action"
            ? () => actions.onUpdate(model.candidate)
            : undefined}
        >
          {columnJobStateActionLabel(desiredState)}
        </button>
      </div>
    )}
    {model.kind === "unconfirmed" ? <>
      <p role="alert">{model.recovery.message}</p>
      <div className="column-workspace__actions">
        {refreshCandidate === undefined ? null : (
          <button
            type="button"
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

export function columnJobStateUpdateIsVisible(
  model: JobStateUpdatePanelModel,
  showSelectedAction: boolean
): model is Exclude<JobStateUpdatePanelModel, { kind: "hidden" }> {
  return model.kind !== "hidden" &&
    (model.kind !== "action" || showSelectedAction);
}
