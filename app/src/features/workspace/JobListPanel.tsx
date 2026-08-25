import type { JobRef } from "../../api/job-ref";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { StatusDisplay } from "../../ui/StatusDisplay";
import {
  type JobListPanelModel
} from "./job-list-panel-model";
import { PreviewFacts } from "./PreviewFacts";
import { RelativeTime } from "../RelativeTime";
import { LastRefreshed } from "./LastRefreshed";
import { stateDisplay } from "./state-display";

export type JobListPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
  onSelect: (jobRef: JobRef) => void;
}>;

export type JobListPanelProps = Readonly<{
  model: JobListPanelModel;
  actions: JobListPanelActions;
}>;

export function JobListPanel({ model, actions }: JobListPanelProps) {
  const { readBlocked, header, body } = model;
  return (
    <section className="workspace-panel" aria-label="Job list">
      <div className="job-list-controls">
        <div>
          <h3>Jobs</h3>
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
        <AdmittedButton
          className="secondary-button"
          onClick={actions.onRefresh}
          blocked={readBlocked}
          aria-label="Refresh jobs"
          aria-describedby="job-list-scope-status"
          busy={header.busy}
        >
          Refresh
        </AdmittedButton>
      </div>
      {body.kind === "idle" ? null : body.kind === "initial-loading" ? (
        <p role="status">{body.message}</p>
      ) : (
        <div className="job-list-result">
          {body.failure !== null ? (
            <div>
              <p role="alert">{body.failure.message}</p>
              <AdmittedButton
                className="secondary-button"
                blocked={readBlocked}
                onClick={body.failure.command === "continue"
                  ? actions.onContinue
                  : actions.onRefresh}
              >
                {body.failure.label}
              </AdmittedButton>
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
                        label: "Job",
                        value: <OpaqueIdentifier value={job.jobRef} label="Job reference" />
                      },
                      {
                        label: "Created",
                        value: <RelativeTime timestamp={job.createdAt} />
                      },
                      { label: "Analysis kind", value: job.analysisKindRef },
                      {
                        label: "State",
                        value: <StatusDisplay {...stateDisplay(job.state)} />
                      }
                    ]} />
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {body.continuation !== null ? (
            <AdmittedButton
              className="secondary-button"
              blocked={readBlocked}
              busy={body.continuation.state === "busy"}
              onClick={actions.onContinue}
            >
              Load more jobs
            </AdmittedButton>
          ) : null}
        </div>
      )}
    </section>
  );
}
