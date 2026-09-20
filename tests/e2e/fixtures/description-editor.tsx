import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ColumnUploadDescription, ColumnUploadDescriptionRecovery } from "/src/features/workspace/ColumnUploadDescription";
import { JobDescriptionEditor } from "/src/features/workspace/JobDescriptionEditor";
import { useSelectedJobDescriptionEditor } from "/src/features/workspace/use-selected-job-description-editor";
import { DetailCard } from "/src/ui/DetailCard";
import { DetailCardContent } from "/src/ui/DetailCardContent";

const noop = () => {};
const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:one", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` };
const description = "A description that wraps when the details column is narrow.";
const upload = { uploadRef: target.uploadRef, description };
const commands = { save: noop, interrupt: noop, discard: noop };

function UploadEditor({ phase }) {
  const state = phase === "idle" ? { status: "idle" }
    : { status: phase, target, base: upload, description };
  return <ColumnUploadDescription target={target} upload={upload} state={state} ready commands={commands}
    recoveryControls={<ColumnUploadDescriptionRecovery state={state} scope={target.scope}
      ready reading={false} commands={commands} reads={{ select: noop }} inline />} />;
}

function JobEditor({ phase }) {
  const selected = { currentDescription: description, descriptionUpdateBlocked: false,
    descriptionUpdate: { kind: phase === "idle" ? "none" : phase } };
  const editor = useSelectedJobDescriptionEditor(selected);
  return <JobDescriptionEditor editor={editor} savedDescription={description} statusId="job-status"
    onSave={noop} onCancelPreparation={phase === "preparing" ? noop : undefined}>
    <span id="job-status" className="column-workspace__state-label">{editor.statusMessage}</span>
  </JobDescriptionEditor>;
}

const host = document.createElement("div");
document.body.replaceChildren(host);
const root = createRoot(host);
export function show(kind, phase, width) {
  host.style.width = `${width}rem`;
  flushSync(() => root.render(<DetailCard><DetailCardContent>
    {kind === "Upload" ? <UploadEditor phase={phase} /> : <JobEditor phase={phase} />}
    <p data-following-content>Details following the description</p>
  </DetailCardContent></DetailCard>));
}
