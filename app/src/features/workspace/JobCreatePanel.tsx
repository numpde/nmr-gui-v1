import { JobCreateReadFailure } from "./JobCreateReadFailure";
import { useEffect, useRef } from "react";

import { AdmittedButton } from "../../ui/AdmittedButton";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { useFocusOwnership } from "../focus-ownership";
import { JobCreateUnconfirmedRecovery } from "./JobCreateUnconfirmedRecovery";
import {
  JOB_ANALYSIS_INPUT_HINT,
  JOB_DESCRIPTION_HINT
} from "./job-input-hints";
import { PreviewFacts } from "./PreviewFacts";
import {
  panelJobCreateBlockedMessage,
  type JobCreatePanelMode,
  type JobCreatePanelModel
} from "./job-create-panel-model";

export type JobCreatePanelActions = Readonly<{
  onDescriptionChange: (description: string) => void;
  onSpecificationChange: (specification: string) => void;
  onRetrySameSubmission: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onStartNewSubmission: () => void;
  onReadCommittedJob: () => boolean;
  onSubmit: () => void;
}>;

export type JobCreatePanelProps = Readonly<{
  contextChangeBlocked?: boolean;
  model: JobCreatePanelModel;
  actions: JobCreatePanelActions;
}>;

export function JobCreatePanel({ model, actions, contextChangeBlocked = false }: JobCreatePanelProps) {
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
  const statusMessage = mode.kind === "committed" || mode.kind === "unconfirmed"
    ? undefined
    : mode.kind === "rejected"
      ? mode.retryBlockedMessage ?? mode.outcomeMessage
      : mode.kind === "editing"
        ? mode.start.status === "blocked"
          ? panelJobCreateBlockedMessage(mode.start.reason)
          : undefined
        : mode.statusMessage;
  const editingIssue = mode.kind === "editing" ? mode.issue : undefined;
  const issueTarget = editingIssue?.kind === "input"
    ? editingIssue.target
    : undefined;

  useEffect(() => {
    const previous = previousTag.current;
    previousTag.current = mode.kind;
    if (!focusOwned.current) return;
    if (mode.kind === "editing") {
      if (previous === "committed") {
        editingRef.current?.focus();
      } else if (previous === "signing") {
        nextActionRef.current?.focus();
      }
      return;
    }
    if (mode.kind === "awaiting-confirmation") {
      nextActionRef.current?.focus();
      return;
    }
    const focusTarget = focusStatus
      ? recoveryStatusRef.current
      : nextActionRef.current ?? recoveryStatusRef.current;
    focusTarget?.focus();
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
            label: "Operation reference",
            value: draft.operationRef ?? "Not assigned"
          }
        ]} />
      </details>
      <div className="preview-block">
        <textarea
          className="job-description-input"
          aria-label="Job description"
          aria-invalid={issueTarget === "description" || undefined}
          aria-describedby={issueTarget === "description"
            ? "job-create-input-issue"
            : undefined}
          value={draft.description}
          readOnly={draft.locked}
          placeholder={JOB_DESCRIPTION_HINT}
          onChange={(event) => {
            actions.onDescriptionChange(event.currentTarget.value);
          }}
        />
        {issueTarget === "description"
          ? <span id="job-create-input-issue" role="alert">{
              editingIssue?.message
            }</span>
          : null}
      </div>
      <div className="preview-block">
        <textarea
          className="job-analysis-input"
          aria-label="Analysis input"
          aria-invalid={issueTarget === "analysis-input" || undefined}
          aria-describedby={issueTarget === "analysis-input"
            ? "job-create-input-issue"
            : undefined}
          ref={editingRef}
          value={draft.specification}
          readOnly={draft.locked}
          placeholder={JOB_ANALYSIS_INPUT_HINT}
          onChange={(event) => {
            actions.onSpecificationChange(event.currentTarget.value);
          }}
        />
        {issueTarget === "analysis-input"
          ? <span id="job-create-input-issue" role="alert">{
              editingIssue?.message
            }</span>
          : null}
      </div>
      <div className="workflow-actions" ref={actionGroupRef}>
        {mode.kind === "unconfirmed" ? (
          <JobCreateUnconfirmedRecovery
            view={mode.recovery}
            statusRef={recoveryStatusRef}
            retryButtonRef={nextActionRef}
            onRetry={actions.onRetrySameSubmission}
          />
        ) : mode.kind === "committed" ? (
          <>
            <button
              type="button"
              className="secondary-button"
              ref={nextActionRef}
              onClick={actions.onReadCommittedJob}
              disabled={contextChangeBlocked || !mode.committedReadAllowed}
              aria-busy={mode.jobRead.status === "running"}
            >
              Open created Job
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={contextChangeBlocked}
              onClick={actions.onStartNewSubmission}
            >
              Start new submission
            </button>
          </>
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
            aria-describedby={statusMessage === undefined
              ? undefined
              : "job-create-admission-status"}
          >
            Create job
          </AdmittedButton>
        )}
        {statusMessage === undefined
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
                {statusMessage}
              </span>
            )}
        {editingIssue === undefined || issueTarget !== undefined
          ? null
          : <span id="job-create-input-issue" role="alert">{
              editingIssue.message
            }</span>}
      </div>
      <JobCreateResultView mode={mode} />
    </section>
  );
}

function JobCreateResultView({ mode }: { mode: JobCreatePanelMode }) {
  if (mode.kind !== "committed") return null;
  return (
    <div className="job-create-result">
      <p>
        {mode.result.replayed ? "Already submitted" : "Submitted"} ({
          mode.result.httpStatus
        }): <OpaqueIdentifier value={mode.result.jobRef} label="Job reference" />
      </p>
      <JobCreateReadFailure read={mode.jobRead} />
      <PreviewFacts facts={[
        { label: "Project", value: mode.result.projectRef },
        { label: "Analysis kind", value: mode.result.analysisKindRef },
        {
          label: "Specification fingerprint",
          value: <OpaqueIdentifier value={mode.result.specificationFingerprint} label="specification fingerprint" />
        }
      ]} />
    </div>
  );
}
