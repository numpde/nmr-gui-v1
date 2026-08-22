import { useEffect, useState } from "react";

import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { JOB_DESCRIPTION_HINT } from "./job-input-hints";
import { stateSentence } from "./state-display";
import { PreviewFacts } from "./PreviewFacts";
import {
  formatTimestampForDisplay,
  RelativeTime
} from "../RelativeTime";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsPanelModel,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";

export type SelectedJobDetailsPanelActions = Readonly<{
  onSaveDescription: (description: string) => void;
  onCancelDescriptionPreparation: () => void;
  onPauseDescriptionRecovery: () => void;
  onResumeDescriptionRecovery: () => void;
  onDiscardDescriptionRecovery: () => void;
  onReadSpecification: () => void;
}>;

export type SelectedJobDetailsPanelProps = Readonly<{
  model: SelectedJobDetailsPanelModel;
  actions: SelectedJobDetailsPanelActions;
}>;

export function SelectedJobDetailsPanel({
  model,
  actions
}: SelectedJobDetailsPanelProps) {
  return (
    <>
      {model.unrelatedRecovery !== null ? (
        <JobDescriptionRecoveryPanel
          view={model.unrelatedRecovery}
          actions={actions}
        />
      ) : null}
      {model.selected === null ? (
        <section
          id="selected-job-details"
          className="selected-job-panel"
          aria-label="Selected Job details"
        >
          <h3>Selected job</h3>
          <p>No job selected.</p>
        </section>
      ) : (
        <SelectedJobDescriptionEditor
          key={model.selected.resourceKey}
          selected={model.selected}
          actions={actions}
        />
      )}
    </>
  );
}

function JobDescriptionRecoveryPanel({
  view,
  actions
}: Readonly<{
  view: JobDescriptionRecoveryView;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return (
    <section className="selected-job-panel" aria-label="Description update recovery">
      <h3>Description update recovery</h3>
      <p role="status">{view.message}</p>
      <PreviewFacts facts={[
        { label: "Job", value: <OpaqueIdentifier value={view.jobRef} label="Job reference" /> },
        { label: "Project", value: view.projectRef },
        { label: "Principal", value: view.actorRef },
        { label: "API origin", value: view.apiOrigin }
      ]} />
      <div className="workflow-actions">
        <JobDescriptionRecoveryAction
          view={view}
          actions={actions}
        />
      </div>
    </section>
  );
}

function JobDescriptionRecoveryAction({
  view,
  onResume,
  actions
}: Readonly<{
  view: JobDescriptionRecoveryView | Extract<
    SelectedJobDescriptionUpdateView,
    { kind: "unconfirmed" | "not-tracked" }
  >;
  onResume?: () => void;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return view.kind === "unconfirmed" ? (
    <button
      key="pause-description-recovery"
      type="button"
      className="secondary-button"
      onClick={actions.onPauseDescriptionRecovery}
    >
      Pause description recovery
    </button>
  ) : (
    <>
      <button
        key="resume-description-recovery"
        type="button"
        className="secondary-button"
        disabled={onResume === undefined}
        onClick={onResume}
      >
        Resume description recovery
      </button>
      <button
        key="discard-description-recovery"
        type="button"
        className="secondary-button"
        onClick={actions.onDiscardDescriptionRecovery}
      >
        Discard description recovery
      </button>
    </>
  );
}

function SelectedJobDescriptionEditor({
  selected,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelActions;
}>) {
  const currentDescription = selected.currentDescription;
  const [editor, setEditor] = useState<{
    draft: string;
    editBase: string | null;
  }>(() => ({ draft: currentDescription, editBase: null }));
  const { draft, editBase } = editor;

  useEffect(() => {
    setEditor((current) => {
      if (current.editBase === null) {
        return current.draft === currentDescription
          ? current
          : { draft: currentDescription, editBase: null };
      }
      return current.draft === currentDescription
        ? { draft: currentDescription, editBase: null }
        : current;
    });
  }, [currentDescription]);

  const update = selected.descriptionUpdate;
  const unconfirmed = update.kind === "unconfirmed" ? update : null;
  const notTracked = update.kind === "not-tracked" ? update : null;
  const recovery = unconfirmed ?? notTracked;
  const preparing = update.kind === "preparing";
  const running = update.kind === "running";
  const busy = preparing || running;
  const draftChanged = draft !== currentDescription;
  const retryingSameDescription = unconfirmed !== null &&
    draft === unconfirmed.description;
  const remoteChanged = editBase !== null &&
    currentDescription !== editBase &&
    draftChanged;
  const statusMessage = descriptionStatus(update, draft);

  return (
    <section
      id="selected-job-details"
      className="selected-job-panel"
      aria-label="Selected Job details"
    >
      <h3>Selected job</h3>
      {selected.retained ? (
        <p className="message-warning" role="status">
          Showing details from the last successful refresh. Refresh jobs before
          acting on them.
        </p>
      ) : null}
      <div className="job-description-editor">
        <div className="preview-block">
          <textarea
            className="job-description-input"
            aria-label="Human description"
            value={draft}
            readOnly={busy}
            placeholder={JOB_DESCRIPTION_HINT}
            aria-describedby="job-description-status"
            onChange={(event) => {
              const nextDraft = event.currentTarget.value;
              setEditor((current) => ({
                draft: nextDraft,
                editBase: nextDraft === currentDescription
                  ? null
                  : current.editBase ?? currentDescription
              }));
            }}
          />
        </div>
        {remoteChanged ? (
          <p role="alert">
            The current description changed while you were editing. Your
            draft is preserved; reset it to use the newly loaded value.
          </p>
        ) : null}
        <div className="workflow-actions">
          <button
            type="button"
            className="primary-button"
            disabled={
              selected.descriptionUpdateBlocked ||
              busy ||
              notTracked !== null ||
              !draftChanged ||
              (unconfirmed !== null && !retryingSameDescription)
            }
            aria-busy={busy}
            onClick={() => actions.onSaveDescription(draft)}
          >
            {retryingSameDescription
              ? "Retry same description"
              : "Save description"}
          </button>
          {draftChanged && !busy ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setEditor({
                draft: currentDescription,
                editBase: null
              })}
            >
              Reset draft
            </button>
          ) : null}
          {preparing ? (
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onCancelDescriptionPreparation}
            >
              Cancel description preparation
            </button>
          ) : null}
          <span id="job-description-status" role="status">
            {unconfirmed !== null && !retryingSameDescription
              ? "Retry the unconfirmed value exactly, or refresh jobs before sending a different edit."
              : statusMessage}
          </span>
          {recovery !== null ? (
            <JobDescriptionRecoveryAction
              view={recovery}
              onResume={actions.onResumeDescriptionRecovery}
              actions={actions}
            />
          ) : null}
        </div>
      </div>
      <SpecificationView selected={selected} onRead={actions.onReadSpecification} />
      <PreviewFacts facts={[
        {
          label: "Reference",
          value: <OpaqueIdentifier value={selected.facts.jobRef} label="Job reference" />
        },
        { label: "State", value: stateSentence(selected.facts.state) },
        {
          label: "Created",
          value: <>
            <RelativeTime timestamp={selected.facts.createdAt} /> ({
              formatTimestampForDisplay(selected.facts.createdAt)
            })
          </>
        },
        { label: "Project", value: selected.facts.projectRef },
        { label: "Analysis kind", value: selected.facts.analysisKindRef },
        { label: "Submitter", value: selected.facts.submitterRef },
        { label: "Operation", value: selected.facts.operationRef },
        {
          label: "Request fingerprint",
          value: <OpaqueIdentifier value={selected.facts.requestFingerprint} label="request fingerprint" />
        },
        {
          label: "Specification fingerprint",
          value: <OpaqueIdentifier value={selected.facts.specificationFingerprint} label="specification fingerprint" />
        }
      ]} />
    </section>
  );
}

function descriptionStatus(
  update: SelectedJobDescriptionUpdateView,
  draft: string
): string {
  switch (update.kind) {
    case "preparing":
      return "Preparing description update.";
    case "running":
      return "Saving description.";
    case "unconfirmed":
    case "not-tracked":
    case "observed":
      return update.message;
    case "saved":
      return draft === update.description ? "Description saved." : "";
    case "invalid":
      return draft === update.attemptedDescription ? update.message : "";
    case "none":
      return "";
  }
}

function SpecificationView({
  selected,
  onRead
}: Readonly<{
  selected: SelectedJobDetailsView;
  onRead: () => void;
}>) {
  switch (selected.specification.kind) {
    case "conflicted":
      return <p className="message-error" role="alert">
        {selected.specification.message}
      </p>;
    case "loaded":
      return <div className="preview-block">
        <textarea
          className="job-analysis-input"
          readOnly
          aria-label="Selected Job analysis input"
          value={selected.specification.specification}
        />
      </div>;
    case "error":
      return <div className="workflow-actions">
        <p className="message-error" role="alert">
          {selected.specification.message}
        </p>
        <button type="button" className="secondary-button" onClick={onRead}>
          Try loading analysis input again
        </button>
      </div>;
    case "loading":
      return <p className="message-hint" role="status">
        {selected.specification.message}
      </p>;
  }
}
