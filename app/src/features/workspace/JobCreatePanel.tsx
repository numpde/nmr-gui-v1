import { StopOperationIcon } from "../../ui/OperationInterruptionButton";
import { DescriptionField } from "../../ui/DescriptionField";
import { JobCreateReadFailure } from "./JobCreateReadFailure";
import { useEffect, useRef } from "react";

import { SymbolButton } from "../../ui/SymbolButton";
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
import { JOB_CREATE_LABELS } from "./job-create-presentation";
import { JOB_LABELS } from "./job-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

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
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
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
      ? mode.retryBlockedMessage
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
    if (!focusOwned.current || issueTarget === undefined) return;
    (issueTarget === "description" ? descriptionRef : editingRef).current?.focus();
  }, [editingIssue, issueTarget]);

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
    <section className="workspace-panel" aria-label={JOB_CREATE_LABELS.create}>
      <h3>{JOB_CREATE_LABELS.create}</h3>
      <details className="submission-identity">
        <summary>Advanced submission identity</summary>
        <PreviewFacts facts={[
          {
            label: RESOURCE_LABELS.project,
            value: draft.displayedProjectRef || "Not selected"
          },
          {
            label: RESOURCE_LABELS.analysisKind,
            value: draft.analysisKindRef ?? "Not selected"
          },
          {
            label: REFERENCE_LABELS.operation,
            value: draft.operationRef ?? "Not assigned"
          }
        ]} />
      </details>
      <div className="preview-block">
        <DescriptionField ref={descriptionRef} label={JOB_LABELS.newDescription}
          invalid={issueTarget === "description"}
          value={draft.description} readOnly={draft.locked} placeholder={JOB_DESCRIPTION_HINT}
          onChange={actions.onDescriptionChange}
        />
      </div>
      <div className="preview-block">
        <textarea
          className="job-analysis-input"
          aria-label={RESOURCE_LABELS.analysisInput}
          aria-invalid={issueTarget === "analysis-input" || undefined}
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
          />
        ) : mode.kind === "committed" ? (
          <>
            <SymbolButton
              label="Open created Job"
              symbol="→"
              ref={nextActionRef}
              onClick={actions.onReadCommittedJob}
              disabled={contextChangeBlocked || !mode.committedReadAllowed}
              busy={mode.jobRead.status === "running"}
            />
            <SymbolButton
              label="Start new submission"
              symbol="+"
              busy={false}
              disabled={contextChangeBlocked}
              onClick={actions.onStartNewSubmission}
            />
          </>
        ) : mode.kind === "signing" ? (
          <>
            <SymbolButton
              label={mode.busyCommand}
              symbol="+"
              disabled
              busy
            />
            <SymbolButton
              label={mode.cancelPreparationLabel}
              symbol={<StopOperationIcon />}
              busy={false}
              disabled={false}
              ref={nextActionRef}
              onClick={actions.onCancelPreparation}
            />
          </>
        ) : mode.kind === "awaiting-confirmation" ? (
          <>
            <SymbolButton
              label={mode.busyCommand}
              symbol="+"
              disabled
              busy
            />
            <SymbolButton
              label={ACTION_LABELS.stopWaiting}
              symbol={<StopOperationIcon />}
              busy={false}
              disabled={false}
              ref={nextActionRef}
              onClick={actions.onStopWaiting}
            />
          </>
        ) : mode.kind === "rejected" ? (
          <SymbolButton
            label={JOB_CREATE_LABELS.tryAgain}
            symbol="↻"
            busy={false}
            ref={nextActionRef}
            onClick={actions.onRetrySameSubmission}
            disabled={!mode.retryAllowed}
          />
        ) : (
          <SymbolButton
            className="primary-button"
            label={JOB_CREATE_LABELS.create}
            symbol="+"
            busy={false}
            disabled={false}
            ref={nextActionRef}
            {...(mode.start.status === "blocked"
              ? { blocked: true }
              : { onClick: actions.onSubmit })}
            {...(statusMessage === undefined
              ? {}
              : { "aria-describedby": "job-create-admission-status" })}
          />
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
        }): <OpaqueIdentifier value={mode.result.jobRef} label={REFERENCE_LABELS.job} />
      </p>
      <JobCreateReadFailure read={mode.jobRead} />
      <PreviewFacts facts={[
        { label: RESOURCE_LABELS.project, value: mode.result.projectRef },
        { label: RESOURCE_LABELS.analysisKind, value: mode.result.analysisKindRef },
        {
          label: METADATA_LABELS.specificationFingerprint,
          value: <OpaqueIdentifier value={mode.result.specificationFingerprint} label={REFERENCE_LABELS.specificationHashValue} />
        }
      ]} />
    </div>
  );
}
