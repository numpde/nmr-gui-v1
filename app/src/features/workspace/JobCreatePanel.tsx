import { useEffect, useRef } from "react";

import { AdmittedButton } from "../../ui/AdmittedButton";
import { useFocusOwnership } from "../focus-ownership";
import { JobCreateUnconfirmedRecovery } from "./JobCreateUnconfirmedRecovery";
import { PreviewFacts } from "./PreviewFacts";
import type { JobCreatePanelModel } from "./job-create-panel-model";
import { stateLabel } from "./state-display";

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
  const {
    workflow,
    draft,
    retry,
    observation,
    observationDecision,
    draftLocked,
    displayedProjectRef,
    retryAllowed,
    observationStatus,
    statusMessage,
    busyCommand,
    recoveryOrigin,
    recoveryOriginMatches,
    recoveryActorMatches,
    canResumeTracking,
    openCreatedJobAllowed,
    start
  } = model;
  const nextActionRef = useRef<HTMLButtonElement>(null);
  const editingRef = useRef<HTMLTextAreaElement>(null);
  const recoveryStatusRef = useRef<HTMLParagraphElement>(null);
  const actionGroupRef = useRef<HTMLDivElement>(null);
  const focusOwned = useFocusOwnership(actionGroupRef);
  const previousTag = useRef(workflow.tag);

  useEffect(() => {
    const previous = previousTag.current;
    previousTag.current = workflow.tag;
    if (!focusOwned.current) return;
    if (
      workflow.tag === "editing" &&
      (previous === "not-tracked" || previous === "collision")
    ) {
      editingRef.current?.focus();
    } else if (
      workflow.tag === "unconfirmed" ||
      workflow.tag === "not-tracked" ||
      workflow.tag === "committed" ||
      workflow.tag === "observed" ||
      workflow.tag === "collision" ||
      workflow.tag === "rejected" ||
      workflow.tag === "signing" ||
      (workflow.tag === "editing" &&
        (previous === "signing" || previous === "committed"))
    ) {
      const focusTarget = retry.status === "blocked"
        ? recoveryStatusRef.current
        : nextActionRef.current ?? recoveryStatusRef.current;
      focusTarget?.focus();
    } else if (workflow.tag === "awaiting-confirmation") {
      nextActionRef.current?.focus();
    }
  }, [retry.status, workflow.tag]);

  return (
    <section className="workspace-panel" aria-label="Create job">
      <h3>Create job</h3>
      <details className="submission-identity">
        <summary>Advanced submission identity</summary>
        <PreviewFacts facts={[
          { label: "Project", value: displayedProjectRef || "Not selected" },
          {
            label: "Analysis kind",
            value: draft.analysisKindRef ?? "Not selected"
          },
          {
            label: "Job reference",
            value: draft.identity?.jobRef ?? "Not assigned"
          },
          {
            label: "Operation reference",
            value: draft.identity?.operationRef ?? "Not assigned"
          }
        ]} />
      </details>
      <div className="preview-block">
        <textarea
          className="job-description-input"
          aria-label="Job description"
          value={draft.description}
          readOnly={draftLocked}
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
          readOnly={draftLocked}
          placeholder={JOB_ANALYSIS_INPUT_HINT}
          onChange={(event) => {
            actions.onSpecificationChange(event.currentTarget.value);
          }}
        />
      </div>
      <div className="workflow-actions" ref={actionGroupRef}>
        {workflow.tag === "unconfirmed" ? (
          <JobCreateUnconfirmedRecovery
            statusMessage={statusMessage!}
            statusRef={recoveryStatusRef}
            observation={observation}
            observationDecision={observationDecision}
            observationStatus={observationStatus}
            retryAllowed={retryAllowed}
            retryButtonRef={nextActionRef}
            onRetry={actions.onRetrySameSubmission}
            onStopTracking={actions.onStopTracking}
          />
        ) : workflow.tag === "not-tracked" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onCheckReference}
              aria-describedby={observationStatus === ""
                ? undefined
                : "job-create-observation-status"}
              disabled={
                observation.status === "running" ||
                observationDecision.status !== "ready"
              }
              aria-busy={observation.status === "running"}
            >
              Check again
            </button>
            {observationStatus === "" ? null : (
              <span id="job-create-observation-status" role="status">
                {observationStatus}
              </span>
            )}
          </>
        ) : null}
        {workflow.tag === "unconfirmed" ? null :
        workflow.tag === "not-tracked" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              ref={canResumeTracking ? nextActionRef : undefined}
              onClick={actions.onResumeTracking}
              disabled={!canResumeTracking}
            >
              Resume same submission
            </button>
            <button
              type="button"
              className="secondary-button"
              ref={!canResumeTracking ? nextActionRef : undefined}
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
            {!recoveryOriginMatches && recoveryOrigin !== null ? (
              <span role="status">
                Restore {recoveryOrigin} to resume the same submission, or
                start a different submission here.
              </span>
            ) : null}
            {!recoveryActorMatches ? (
              <span role="status">
                This submission was signed as {workflow.attempt.actorRef}.
                Import a credential for that principal to resume it, or start
                a different submission here.
              </span>
            ) : null}
          </>
        ) : workflow.tag === "collision" ? (
          <button
            type="button"
            className="primary-button"
            onClick={actions.onStartDifferentSubmission}
            ref={nextActionRef}
          >
            Start different submission
          </button>
        ) : workflow.tag === "committed" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onOpenCreatedJob}
              disabled={!openCreatedJobAllowed}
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
        ) : workflow.tag === "observed" ? (
          <button
            type="button"
            className="primary-button"
            ref={nextActionRef}
            onClick={actions.onStartNewSubmission}
          >
            Start new submission
          </button>
        ) : workflow.tag === "signing" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              disabled
              aria-busy="true"
            >
              {busyCommand}
            </button>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onCancelPreparation}
            >
              {workflow.resume.tag === "editing"
                ? "Cancel preparation"
                : "Cancel retry preparation"}
            </button>
          </>
        ) : workflow.tag === "awaiting-confirmation" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              disabled
              aria-busy="true"
            >
              {busyCommand}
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
        ) : workflow.tag === "rejected" ? (
          <button
            type="button"
            className="secondary-button"
            ref={nextActionRef}
            onClick={actions.onRetrySameSubmission}
            disabled={!retryAllowed}
          >
            Try same submission again
          </button>
        ) : (
          <AdmittedButton
            className="primary-button"
            ref={nextActionRef}
            onClick={actions.onSubmit}
            blocked={start.status === "blocked"}
            aria-describedby={statusMessage === undefined
              ? undefined
              : "job-create-admission-status"}
          >
            Create job
          </AdmittedButton>
        )}
        {workflow.tag === "unconfirmed" || statusMessage === undefined
          ? null
          : (
              <span id="job-create-admission-status" role="status">
                {statusMessage}
              </span>
            )}
      </div>
      <JobCreateResultView model={model} />
    </section>
  );
}

function JobCreateResultView({ model }: { model: JobCreatePanelModel }) {
  const { workflow } = model;
  if (workflow.tag === "observed") {
    return (
      <div className="job-create-result">
        <PreviewFacts facts={[
          { label: "Project", value: workflow.snapshot.projectRef },
          { label: "Analysis kind", value: workflow.snapshot.analysisKindRef },
          { label: "State", value: stateLabel(workflow.snapshot.state) }
        ]} />
      </div>
    );
  }
  if (workflow.tag !== "committed") return null;
  return (
    <div className="job-create-result">
      <p>
        {workflow.response.replayed ? "Already submitted" : "Submitted"} ({
          workflow.httpStatus
        }): {workflow.response.jobRef}
      </p>
      <PreviewFacts facts={[
        { label: "Project", value: workflow.response.projectRef },
        { label: "Analysis kind", value: workflow.response.analysisKindRef },
        {
          label: "Specification fingerprint",
          value: workflow.response.specificationFingerprint
        }
      ]} />
    </div>
  );
}
