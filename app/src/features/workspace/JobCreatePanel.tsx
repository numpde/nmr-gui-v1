import { useEffect, useRef } from "react";

import { AdmittedButton } from "../../ui/AdmittedButton";
import { useFocusOwnership } from "../focus-ownership";
import { JobCreateUnconfirmedRecovery } from "./JobCreateUnconfirmedRecovery";
import { PreviewFacts } from "./PreviewFacts";
import type {
  JobCreatePanelMode,
  JobCreatePanelModel
} from "./job-create-panel-model";

const JOB_DESCRIPTION_HINT = "Describe this analysis job briefly.";
const JOB_ANALYSIS_INPUT_HINT =
  "Type/paste the data here. It will be sent to the analysis provider as-is.";

export type JobCreatePanelActions = Readonly<{
  onDescriptionChange: (description: string) => void;
  onSpecificationChange: (specification: string) => void;
  onRetrySameSubmission: () => void;
  onCheckReference: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onStopTracking: () => void;
  onResumeTracking: () => void;
  onStartDifferentSubmission: () => void;
  onStartNewSubmission: () => void;
  onOpenCreatedJob: () => void;
  onSubmit: () => void;
}>;

export type JobCreatePanelProps = Readonly<{
  model: JobCreatePanelModel;
  actions: JobCreatePanelActions;
}>;

export function JobCreatePanel({ model, actions }: JobCreatePanelProps) {
  const { draft, mode } = model;
  const nextActionRef = useRef<HTMLButtonElement>(null);
  const editingRef = useRef<HTMLTextAreaElement>(null);
  const recoveryStatusRef = useRef<HTMLParagraphElement>(null);
  const actionGroupRef = useRef<HTMLDivElement>(null);
  const focusOwned = useFocusOwnership(actionGroupRef);
  const previousTag = useRef(mode.kind);
  const focusStatus =
    (mode.kind === "unconfirmed" || mode.kind === "rejected") &&
    mode.focusStatus;

  useEffect(() => {
    const previous = previousTag.current;
    previousTag.current = mode.kind;
    if (!focusOwned.current) return;
    if (
      mode.kind === "editing" &&
      (previous === "not-tracked" || previous === "collision")
    ) {
      editingRef.current?.focus();
    } else if (
      mode.kind === "unconfirmed" ||
      mode.kind === "not-tracked" ||
      mode.kind === "committed" ||
      mode.kind === "observed" ||
      mode.kind === "collision" ||
      mode.kind === "rejected" ||
      mode.kind === "signing" ||
      (mode.kind === "editing" &&
        (previous === "signing" || previous === "committed"))
    ) {
      const focusTarget = focusStatus
        ? recoveryStatusRef.current
        : nextActionRef.current ?? recoveryStatusRef.current;
      focusTarget?.focus();
    } else if (mode.kind === "awaiting-confirmation") {
      nextActionRef.current?.focus();
    }
  }, [focusStatus, mode.kind]);

  return (
    <section className="workspace-panel" aria-label="Create job">
      <h3>Create job</h3>
      <details className="submission-identity">
        <summary>Advanced submission identity</summary>
        <PreviewFacts facts={[
          {
            label: "Project",
            value: draft.displayedProjectRef || "Not selected"
          },
          {
            label: "Analysis kind",
            value: draft.analysisKindRef ?? "Not selected"
          },
          {
            label: "Job reference",
            value: draft.jobRef ?? "Not assigned"
          },
          {
            label: "Operation reference",
            value: draft.operationRef ?? "Not assigned"
          }
        ]} />
      </details>
      <div className="preview-block">
        <textarea
          className="job-description-input"
          aria-label="Job description"
          value={draft.description}
          readOnly={draft.locked}
          placeholder={JOB_DESCRIPTION_HINT}
          onChange={(event) => {
            actions.onDescriptionChange(event.currentTarget.value);
          }}
        />
      </div>
      <div className="preview-block">
        <textarea
          className="job-analysis-input"
          aria-label="Analysis input"
          ref={editingRef}
          value={draft.specification}
          readOnly={draft.locked}
          placeholder={JOB_ANALYSIS_INPUT_HINT}
          onChange={(event) => {
            actions.onSpecificationChange(event.currentTarget.value);
          }}
        />
      </div>
      <div className="workflow-actions" ref={actionGroupRef}>
        {mode.kind === "unconfirmed" ? (
          <JobCreateUnconfirmedRecovery
            view={mode.recovery}
            statusRef={recoveryStatusRef}
            retryButtonRef={nextActionRef}
            onRetry={actions.onRetrySameSubmission}
            onStopTracking={actions.onStopTracking}
          />
        ) : mode.kind === "not-tracked" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onCheckReference}
              aria-describedby={mode.observationStatus === ""
                ? undefined
                : "job-create-observation-status"}
              disabled={!mode.checkEnabled}
              aria-busy={mode.checkBusy}
            >
              Check again
            </button>
            {mode.observationStatus === "" ? null : (
              <span id="job-create-observation-status" role="status">
                {mode.observationStatus}
              </span>
            )}
          </>
        ) : null}
        {mode.kind === "unconfirmed" ? null :
        mode.kind === "not-tracked" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              ref={mode.canResumeTracking ? nextActionRef : undefined}
              onClick={actions.onResumeTracking}
              disabled={!mode.canResumeTracking}
            >
              Resume same submission
            </button>
            <button
              type="button"
              className="secondary-button"
              ref={!mode.canResumeTracking ? nextActionRef : undefined}
              onClick={actions.onStartDifferentSubmission}
              aria-describedby="job-create-different-submission-warning"
            >
              Start different submission
            </button>
            <span
              id="job-create-different-submission-warning"
              className="message-warning"
              role="alert"
            >
              The earlier Job may already exist. Starting a different
              submission rotates both identifiers and stops exact recovery.
            </span>
            {!mode.originMatches && mode.recoveryOrigin.status === "valid" ? (
              <span role="status">
                Restore {mode.recoveryOrigin.origin} to resume the same submission, or
                start a different submission here.
              </span>
            ) : null}
            {!mode.actorMatches ? (
              <span role="status">
                This submission was signed as {mode.actorRef}.
                Import a credential for that principal to resume it, or start
                a different submission here.
              </span>
            ) : null}
          </>
        ) : mode.kind === "collision" ? (
          <button
            type="button"
            className="primary-button"
            onClick={actions.onStartDifferentSubmission}
            ref={nextActionRef}
          >
            Start different submission
          </button>
        ) : mode.kind === "committed" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onOpenCreatedJob}
              disabled={!mode.openCreatedJobAllowed}
            >
              Open created Job
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onStartNewSubmission}
            >
              Start new submission
            </button>
          </>
        ) : mode.kind === "observed" ? (
          <button
            type="button"
            className="primary-button"
            ref={nextActionRef}
            onClick={actions.onStartNewSubmission}
          >
            Start new submission
          </button>
        ) : mode.kind === "signing" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              disabled
              aria-busy="true"
            >
              {mode.busyCommand}
            </button>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onCancelPreparation}
            >
              {mode.cancelPreparationLabel}
            </button>
          </>
        ) : mode.kind === "awaiting-confirmation" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              disabled
              aria-busy="true"
            >
              {mode.busyCommand}
            </button>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onStopWaiting}
            >
              Stop waiting
            </button>
          </>
        ) : mode.kind === "rejected" ? (
          <button
            type="button"
            className="secondary-button"
            ref={nextActionRef}
            onClick={actions.onRetrySameSubmission}
            disabled={!mode.retryAllowed}
          >
            Try same submission again
          </button>
        ) : (
          <AdmittedButton
            className="primary-button"
            ref={nextActionRef}
            onClick={actions.onSubmit}
            blocked={mode.start.status === "blocked"}
            aria-describedby={mode.statusMessage === undefined
              ? undefined
              : "job-create-admission-status"}
          >
            Create job
          </AdmittedButton>
        )}
        {mode.kind === "unconfirmed" || mode.statusMessage === undefined
          ? null
          : (
              <span
                id="job-create-admission-status"
                role="status"
                ref={mode.kind === "rejected" && mode.focusStatus
                  ? recoveryStatusRef
                  : undefined}
                tabIndex={mode.kind === "rejected" && mode.focusStatus
                  ? -1
                  : undefined}
              >
                {mode.statusMessage}
              </span>
            )}
      </div>
      <JobCreateResultView mode={mode} />
    </section>
  );
}

function JobCreateResultView({ mode }: { mode: JobCreatePanelMode }) {
  if (mode.kind === "observed") {
    return (
      <div className="job-create-result">
        <PreviewFacts facts={[
          { label: "Project", value: mode.result.projectRef },
          { label: "Analysis kind", value: mode.result.analysisKindRef },
          { label: "State", value: mode.result.state }
        ]} />
      </div>
    );
  }
  if (mode.kind !== "committed") return null;
  return (
    <div className="job-create-result">
      <p>
        {mode.result.replayed ? "Already submitted" : "Submitted"} ({
          mode.result.httpStatus
        }): {mode.result.jobRef}
      </p>
      <PreviewFacts facts={[
        { label: "Project", value: mode.result.projectRef },
        { label: "Analysis kind", value: mode.result.analysisKindRef },
        {
          label: "Specification fingerprint",
          value: mode.result.specificationFingerprint
        }
      ]} />
    </div>
  );
}
