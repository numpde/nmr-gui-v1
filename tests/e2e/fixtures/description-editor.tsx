import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ColumnUploadDescription, ColumnUploadDescriptionRecovery } from "/src/features/workspace/ColumnUploadDescription";
import { ColumnUploadDetails } from "/src/features/workspace/ColumnUploadDetails";
import { ColumnJobDetails } from "/src/features/workspace/ColumnJobDetails";
import { SelectedJobDetailsPanel } from "/src/features/workspace/SelectedJobDetailsPanel";

const noop = () => {};
const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:one", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` };
const description = "A description that wraps when the details column is narrow.";
const createdAt = "2026-08-02T10:00:00Z";
const upload = { uploadRef: target.uploadRef, description, byteLength: 12345,
  createdAt, finalizedAt: createdAt, creatorRef: target.scope.principalRef };
const commands = { save: noop, interrupt: noop, discard: noop };
const jobActions = {
  onSaveDescription: noop, onCancelDescriptionPreparation: noop,
  onPauseDescriptionRecovery: noop, onResumeDescriptionRecovery: noop,
  onDiscardDescriptionRecovery: noop, onReadSpecification: noop
};

function UploadDetails({ phase }) {
  const state = phase === "idle" ? { status: "idle" }
    : { status: phase, target, base: upload, description };
  return <ColumnUploadDetails state={{ status: "success", target, upload }} identityColorKey={0}
    actions={null} description={<ColumnUploadDescription target={target} upload={upload}
      state={state} ready commands={commands}
      recoveryControls={<ColumnUploadDescriptionRecovery state={state} scope={target.scope}
        ready reading={false} commands={commands} reads={{ select: noop, refresh: noop }} inline />} />} />;
}

function jobBinding(phase) {
  return { actions: jobActions, model: { unrelatedRecovery: null, selected: {
    resourceKey: "layout-job", retained: false, currentDescription: description,
    descriptionUpdateBlocked: false,
    descriptionUpdate: { kind: phase === "idle" ? "none" : phase },
    specification: { kind: "loaded", specification: "{}" },
    facts: { jobRef: "job:one", state: "open", createdAt, projectRef: "project:one",
      analysisKindRef: "analysis:nmr", submitterRef: "principal:owner",
      operationRef: "operation:one", requestFingerprint: `sha256:${"b".repeat(64)}`,
      specificationFingerprint: `sha256:${"c".repeat(64)}` }
  } } };
}

function JobColumn({ phase }) {
  return <ColumnJobDetails target="selected-job" identityColorKey={0}
    selectedJob={jobBinding(phase)} selectedJobIsCurrent selectedJobInputIsLoading={false}
    manualReadStatus="ready" providerSelection={{ visible: false, recovery: null }}
    providerSelectionActions={{}} providerSelectionEditActions={{}} attachments={null}
    stateUpdate={{ model: { kind: "hidden" }, actions: {} }}
    cancellation={{ model: { selectedAction: { kind: "hidden" }, cancellation: { kind: "idle" } }, actions: {} }}
    deletion={{ state: { status: "idle" }, actions: {} }}
    newFromSelected={{ disabled: false, onStart: noop }} />;
}

const host = document.createElement("div");
document.body.replaceChildren(host);
const root = createRoot(host);
export function show(kind, phase, width) {
  host.style.width = `${width}rem`;
  host.className = kind === "Job panel" ? "" : "column-workspace-root";
  const content = kind === "Upload" ? <UploadDetails phase={phase} />
    : kind === "Job column" ? <JobColumn phase={phase} />
      : <SelectedJobDetailsPanel {...jobBinding(phase)} manualReadStatus="ready" />;
  flushSync(() => root.render(<div data-layout-surface>
    {content}
    <p data-following-content>Content following the details</p>
  </div>));
}
