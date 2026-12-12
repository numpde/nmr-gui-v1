import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ColumnUploadDescription, ColumnUploadDescriptionRecovery } from "/src/features/workspace/ColumnUploadDescription";
import { ColumnUploadDetails } from "/src/features/workspace/ColumnUploadDetails";
import { ColumnJobDetails } from "/src/features/workspace/ColumnJobDetails";
import { observeJobDescriptionUpdate } from "/src/features/workspace/job-description-update-controller";
import { selectedJobDetailsPanelModel } from "/src/features/workspace/selected-job-details-panel-model";
import { beginJobProviderSelectionRead, recordJobProviderSelectionRead } from "/src/features/workspace/job-provider-selection-workflow";
import { jobProviderSelectionPanelModel } from "/src/features/workspace/job-provider-selection-panel-model";
import { columnJobProviderSelection } from "/src/features/workspace/column-job-provider-selection";
import { createUploadDescriptionController } from "/src/features/workspace/upload-description-controller";

const noop = () => {};
const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:one", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` };
const description = "A description that wraps when the details column is narrow.";
const createdAt = "2026-08-02T10:00:00Z";
const upload = { uploadRef: target.uploadRef, description, byteLength: 12345,
  createdAt, finalizedAt: createdAt, creatorRef: target.scope.principalRef };
const writes = [];
const commands = { save: (...args) => writes.push(args), interrupt: noop, discard: noop };
const jobActions = {
  onSaveDescription: (...args) => writes.push(args), onCancelDescriptionPreparation: noop,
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

function JobColumn({ phase, binding = jobBinding(phase), selection = { visible: false, recovery: null } }) {
  return <ColumnJobDetails target="selected-job" identityColorKey={0}
    selectedJob={binding} selectedJobIsCurrent selectedJobInputIsLoading={false}
    providerSelection={selection}
    providerSelectionActions={{ onRead: noop, onBeginEdit: noop }}
    providerSelectionEditActions={{ onApplyEdit: (...args) => writes.push(args), onDiscardEdit: noop }} attachments={null}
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
  host.className = "column-workspace-root";
  const content = kind === "Upload" ? <UploadDetails phase={phase} />
    : <JobColumn phase={phase} />;
  flushSync(() => root.render(<div data-layout-surface>
    {content}
    <p data-following-content>Content following the details</p>
  </div>));
}

// Exercise real reconciliation and presentation together, without a network
// or signing stub claiming to prove HTTP delivery.
const attempted = "Attempted replacement α / 13C";
const jobTarget = { apiOrigin: target.scope.apiOrigin, actorRef: target.scope.principalRef,
  projectRef: target.scope.projectRef, jobRef: "job:one" };
const scope = { ...target.scope, jobRef: jobTarget.jobRef };
const intended = ["provider:intended"];
const other = ["provider:other", "provider:unadvertised"];
export function resetRecovery() {
  writes.length = 0;
  flushSync(() => root.render(null));
}
export function submittedWrites() { return writes; }

export function showRecovery(kind, phase, width = 16) {
  host.style.width = `${width}rem`;
  host.className = "column-workspace-root";
  const current = phase === "same" ? attempted : description;
  let content;
  let feedback = null;
  let providerRefs = null;
  if (kind === "Upload") {
    const controller = createUploadDescriptionController();
    if (phase !== "idle") {
      const attempt = controller.handoff(controller.begin(target, upload, attempted));
      controller.settle(attempt, { status: "unconfirmed", message: "The request outcome is unknown." });
      if (phase === "same" || phase === "different") controller.observe(target);
    }
    const state = controller.read();
    const observed = { ...upload, description: current };
    content = <ColumnUploadDescription target={target} upload={observed} state={state} ready commands={commands}
      recoveryControls={<ColumnUploadDescriptionRecovery state={state} scope={target.scope} ready reading={false}
        commands={commands} reads={{ select: noop, refresh: noop }} inline />} />;
  } else {
    const facts = { ...jobBinding("idle").model.selected.facts, description: current };
    const unknown = { status: "unconfirmed", ...jobTarget, description: attempted, message: "The request outcome is unknown." };
    const update = kind === "Providers" || phase === "idle" ? { status: "idle" }
      : phase === "same" || phase === "different" ? observeJobDescriptionUpdate(unknown, jobTarget, current) : unknown;
    const binding = { actions: jobActions, model: selectedJobDetailsPanelModel({
      selectedJob: { target: { scope: target.scope, selection: jobTarget.jobRef },
        snapshot: facts, observation: "current", specification: "{}" },
      detailRead: { status: "idle" }, descriptionUpdate: update,
      descriptionTarget: jobTarget, descriptionUpdateBlocked: false
    }) };
    if (update.status === "observed") feedback = update.message;
    let selection;
    if (kind === "Providers") {
      const unknown = { status: "unconfirmed", scope, intendedProviderRefs: intended,
        outcome: { message: "The request outcome is unknown." } };
      const reading = beginJobProviderSelectionRead(phase === "idle" ? { status: "idle" } : unknown, scope);
      const workflow = phase === "unconfirmed" ? unknown
        : recordJobProviderSelectionRead(reading, phase === "failed" ? { message: "Read unavailable." }
          : { status: "success", httpStatus: 200, response: { providerRefs: phase === "same" ? intended : other } });
      const model = jobProviderSelectionPanelModel({ state: { workflow, recovery: null },
        selection: { currentJobScope: scope }, availableProviders: [], mutationDisabledReason: undefined });
      selection = columnJobProviderSelection(model, { kind: "complete", providers: [] },
        { beginEditAllowed: true, showJobMembership: true });
      if (model.editor.kind === "observed") feedback = model.editor.message;
      providerRefs = workflow.currentProviderRefs ?? null;
    }
    content = <JobColumn binding={binding} selection={selection} />;
  }
  flushSync(() => root.render(content));
  return { attempted, current, feedback, providerRefs };
}
