import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import type { JobRef } from "../../api/job-ref";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { StatusDisplay } from "../../ui/StatusDisplay";
import {
  type JobListPanelModel
} from "./job-list-panel-model";
import { PreviewFacts } from "./PreviewFacts";
import { RelativeTime } from "../RelativeTime";
import { LastRefreshed } from "./LastRefreshed";
import { stateDisplay } from "../../ui/state-display";
import { JOB_DIRECTORY_LABELS } from "./directory-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export type JobListPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
  onSelect: (jobRef: JobRef) => void;
}>;

export type JobListPanelProps = Readonly<{
  refreshResource: RefreshableResource;
  model: JobListPanelModel;
  actions: JobListPanelActions;
}>;

export function JobListPanel({ refreshResource, model, actions }: JobListPanelProps) {
  const { readBlocked, header, body } = model;
  return (
    <section className="workspace-panel" aria-label="Job list">
      <div className="job-list-controls">
        <div>
          <h3>{RESOURCE_LABELS.jobs}</h3>
          <div id="job-list-scope-status">
            {header.context.kind === "selected-project"
              ? <PreviewFacts facts={[{
                label: "Selected project",
                value: header.context.projectRef
              }]} />
              : <p>{header.context.message}</p>}
          </div>
          <LastRefreshed timestamp={header.lastRefreshedAt} />
        </div>
        <ResourceRefreshButton
          label={JOB_DIRECTORY_LABELS.refresh}
          className="secondary-button"
          aria-describedby="job-list-scope-status"
          disabled={header.busy}
          busy={header.busy}
          blocked={readBlocked} resource={refreshResource}
        />
      </div>
      {body.kind === "idle" ? null : body.kind === "initial-loading" ? (
        <p role="status">{body.message}</p>
      ) : (
        <div className="job-list-result">
          {body.failure !== null ? (
            <div>
              <p role="alert">{body.failure.message}</p>
                <SymbolButton
                  label={body.failure.label}
                  symbol="↻"
                  className="secondary-button"
                  disabled={false}
                  busy={false}
                  {...(readBlocked ? { blocked: true } : {
                    onClick: body.failure.command === "continue"
                      ? actions.onContinue
                      : actions.onRefresh
                  })}
                />
            </div>
          ) : null}
          <p role="status">{body.summaryMessage}</p>
          {body.items.length > 0 ? (
            <ul role="radiogroup" aria-label="Select a Job">
              {body.items.map((job) => (
                <li key={job.jobRef}>
                  <label className="job-list-option">
                    <input
                      type="radio"
                      name="selected-job"
                      value={job.jobRef}
                      checked={body.selectedJobRef === job.jobRef}
                      disabled={body.selectionDisabled}
                      aria-controls="selected-job-details"
                      onChange={(event) => {
                        const selected = body.items.find(
                          (item) => item.jobRef === event.currentTarget.value
                        );
                        if (selected !== undefined) actions.onSelect(selected.jobRef);
                      }}
                    />
                    <strong className="job-description">{job.description}</strong>
                    <PreviewFacts facts={[
                      {
                        label: RESOURCE_LABELS.job,
                        value: <OpaqueIdentifier value={job.jobRef} label={REFERENCE_LABELS.job} />
                      },
                      {
                        label: METADATA_LABELS.created,
                        value: <RelativeTime timestamp={job.createdAt} />
                      },
                      { label: RESOURCE_LABELS.analysisKind, value: job.analysisKindRef },
                      {
                        label: METADATA_LABELS.state,
                        value: <StatusDisplay {...stateDisplay(job.state)} />
                      }
                    ]} />
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {body.continuation !== null ? (
              <SymbolButton
                label={JOB_DIRECTORY_LABELS.more}
                symbol="↓"
                className="secondary-button"
                disabled={false}
                busy={body.continuation.state === "busy"}
                {...(readBlocked ? { blocked: true } : { onClick: actions.onContinue })}
              />
          ) : null}
        </div>
      )}
    </section>
  );
}
