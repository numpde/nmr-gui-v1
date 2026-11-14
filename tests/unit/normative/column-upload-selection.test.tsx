// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnJobUploadSet } from "../../../src/features/workspace/ColumnJobUploadSet";
import { ColumnUploads } from "../../../src/features/workspace/ColumnUploads";
import { retainSelectedJobObservation, selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import type { JobUploadSetState } from "../../../src/features/workspace/job-upload-set-state";
import { createJobUploadSetController } from "../../../src/features/workspace/job-upload-set-controller";
import type { UploadDirectoryState } from "../../../src/features/workspace/upload-directory-state";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";
import { columnFilterMatches } from "../../../src/features/workspace/use-column-filter";

afterEach(cleanup);
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job", "job:attachments") };
const job = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef }))!;
const refs = ["a", "b"].map((hex) => {
  const ref = `upload:sha256:${hex.repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
  return ref;
});
const upload = { uploadRef: refs[1]!, projectRef: scope.projectRef, creatorRef: scope.principalRef,
  description: "New spectrum", byteLength: 3, createdAt: "2026-09-09T00:00:00Z",
  contentHash: `sha256:${"c".repeat(64)}`, finalizedAt: "2026-09-09T00:01:00Z" };
function recovery(target = scope, message = "Response lost.") {
  return { scope: target, message, latestAttemptOutcome: "unconfirmed" as const,
    uncertainties: [{ message, intended: refs }], attempt: {
    status: "updating" as const, scope: target, uploadRefs: [refs[0]!], additions: [upload], intended: refs
  } };
}
function commands() {
  return { read: vi.fn(), beginEdit: vi.fn(), attach: vi.fn(), detach: vi.fn(), restore: vi.fn(),
    save: vi.fn(), cancelEdit: vi.fn(), discardRecovery: vi.fn() };
}

it("filters Upload cards without changing attachment intent, and restores them on clear", () => {
  const actions = commands();
  const onSelect = vi.fn();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [upload.uploadRef], additions: [], removals: []
  } };
  const show = (query: string) => <ColumnUploads filter={content => columnFilterMatches(query, content)}
    selectedVisible selected={{ status: "idle" }} onSelect={onSelect}
    identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
    state={{ status: "success", scope, consumedCursors: [], page: { uploads: [upload], nextCursor: null } }}
    scope={scope} commands={{ read: vi.fn() }} />;
  const view = render(show("SPECTRUM"));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  view.rerender(show("missing"));
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("No matching uploads.");
  view.rerender(show(""));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  expect(actions.detach).not.toHaveBeenCalled();
  expect(actions.attach).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});

it.each(["loaded", "off-page"] as const)("toggles %s Upload membership from the card during selection, without opening details", (location) => {
  const actions = commands();
  const onSelect = vi.fn();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [upload.uploadRef], additions: [], removals: []
  } };
  render(<ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={onSelect}
    identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
    state={{ status: "success", scope, consumedCursors: [],
      page: { uploads: location === "loaded" ? [upload] : [], nextCursor: null } }}
    scope={scope} commands={{ read: vi.fn() }} />);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
  const card = checkbox.closest("article")!;
  fireEvent.click(location === "loaded" ? within(card).getByText(upload.description) : within(card).getByLabelText(upload.uploadRef));
  expect(actions.detach).toHaveBeenCalledExactlyOnceWith(state.view, job, upload.uploadRef);
  expect(onSelect).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(checkbox);
  fireEvent.click(checkbox);
  expect(actions.detach).toHaveBeenCalledTimes(2);
  expect(onSelect).not.toHaveBeenCalled();
});

it("removes a confirmed deleted Upload from off-page cards without discarding another attachment", () => {
  const controller = createJobUploadSetController();
  controller.completeRead(controller.beginRead(scope)!, scope, refs);
  const show = () => <ColumnUploads state={{ status: "success", scope, page: { uploads: [], nextCursor: null }, consumedCursors: [] }}
    selected={{ status: "idle" }} selectedVisible={false} onSelect={vi.fn()} identityColorKey={0}
    job={job} jobUploadSet={controller.read()} jobUploadCommands={commands()} ready scope={scope} commands={{ read: vi.fn() }} />;
  const view = render(show());
  expect(screen.getByRole("button", { name: `Show Upload ${refs[0]}` })).toBeDefined();
  controller.observeUploadDeletion(scope, refs[0]!);
  view.rerender(show());
  expect(screen.queryByRole("button", { name: `Show Upload ${refs[0]}` })).toBeNull();
  expect(screen.getByRole("button", { name: `Show Upload ${refs[1]}` })).toBeDefined();
});

it("allows attachment recovery reads for a retained Job while keeping editing disabled", () => {
  const retained = retainSelectedJobObservation(job, scope)!;
  const actions = commands();
  const show = (state: JobUploadSetState) => <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }}
    identityColorKey={0} job={retained} state={state} commands={actions} ready />;
  const view = render(show({ view: { status: "idle" }, recovery: recovery(scope, "Attachment update unconfirmed.") }));
  const load = screen.getByRole<HTMLButtonElement>("button", { name: "Load upload selection" });
  expect(load.disabled).toBe(false);
  fireEvent.click(load);
  expect(actions.read).toHaveBeenCalledWith(retained);
  view.rerender(show({ recovery: null, view: { status: "ready", scope, uploadRefs: [] } }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit upload selection" }).disabled).toBe(true);
});

it("keeps the selected identities stable on edit and undo, and shows intent while Save is pending", () => {
  const directory: UploadDirectoryState = { status: "success", scope, consumedCursors: [],
    page: { uploads: [upload], nextCursor: null } };
  const renderState = (state: JobUploadSetState) => <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={directory}
    identityColorKey={0} job={job} state={state} commands={commands()} ready />;
  const observed: JobUploadSetState = { recovery: null, view: { status: "ready", scope, uploadRefs: [upload.uploadRef] } };
  const view = render(renderState(observed));
  const summary = () => view.container.querySelector(".column-job-selection-summary")!.textContent;
  const before = summary();
  const editing: JobUploadSetState = { recovery: null, view: { status: "editing", scope,
    uploadRefs: [upload.uploadRef], additions: [], removals: [] } };
  view.rerender(renderState(editing));
  expect(summary()).toBe(before);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" }).disabled).toBe(true);
  view.rerender(renderState({ recovery: null, view: { status: "editing", scope,
    uploadRefs: [upload.uploadRef], additions: [], removals: [upload.uploadRef] } }));
  expect(screen.getByText("No uploads selected.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" }).disabled).toBe(false);
  view.rerender(renderState(editing));
  expect(summary()).toBe(before);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" }).disabled).toBe(true);
  for (const status of ["preparing", "updating"] as const) {
    const saving: JobUploadSetState = { recovery: null, view: { status, scope, uploadRefs: [upload.uploadRef], additions: [], intended: [] } };
    view.rerender(renderState(saving));
    expect(screen.getByText("No uploads selected.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save upload selection" }).getAttribute("aria-busy")).toBe("true");
    const cards = render(<ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job} jobUploadSet={saving}
      jobUploadCommands={commands()} ready state={directory} scope={scope} commands={{ read: vi.fn() }} />);
    const membership = within(cards.container).getByRole<HTMLInputElement>("checkbox");
    expect(membership.checked).toBe(false);
    expect(membership.disabled).toBe(true);
    expect(membership.getAttribute("aria-busy")).toBe("true");
    cards.unmount();
  }
  view.rerender(renderState({ recovery: null, view: { status: "error", scope, message: "Could not read the selection.", messagePlacement: "inline" } }));
  expect(screen.queryByText("No uploads selected.")).toBeNull();
  expect(screen.getByText("Upload selection unknown")).toBeTruthy();
});

it.each([
  { apiOrigin: "https://other.example.test" },
  { credentialRevision: 2 },
  { principalRef: principalRef("principal:other") },
  { projectRef: projectRef("project:other") }
])("does not describe selected uploads with metadata from another authority: %j", (other) => {
  render(<ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "success", scope: { ...scope, ...other }, consumedCursors: [],
    page: { uploads: [upload], nextCursor: null } }} identityColorKey={0} job={job}
    state={{ recovery: null, view: { status: "ready", scope, uploadRefs: [upload.uploadRef] } }} commands={commands()} ready />);
  expect(screen.getByLabelText(upload.uploadRef)).toBeTruthy();
  expect(screen.queryByText(upload.description)).toBeNull();
});

it("keeps staged additions and off-page attachments editable after the metadata directory empties", () => {
  const actions = commands();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [refs[0]!], additions: [upload], removals: []
  } };
  render(<>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }} identityColorKey={0} job={job} state={state} commands={actions} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
      state={{ status: "success", scope, consumedCursors: [], page: { uploads: [], nextCursor: null } }}
      scope={scope} commands={{ read: vi.fn() }} />
  </>);
  const selected = within(screen.getByRole("region", { name: "Job uploads" })).getByRole("list", { name: "Selected uploads" });
  expect(within(selected).getAllByRole("listitem")).toHaveLength(2);
  expect(within(selected).getByLabelText(refs[0]!)).toBeTruthy();
  expect(within(selected).queryByText("New spectrum")).toBeNull();
  const added = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[1]} for this Job` });
  const existing = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` });
  expect(added.checked).toBe(true);
  expect(existing.checked).toBe(true);
  fireEvent.click(added);
  expect(actions.detach).toHaveBeenCalledWith(state.view, job, refs[1]);
  fireEvent.click(existing);
  expect(actions.detach).toHaveBeenCalledWith(state.view, job, refs[0]);
  expect(actions.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save upload selection" }));
  expect(actions.save).toHaveBeenCalledWith(state.view, job);
  fireEvent.click(screen.getByRole("button", { name: "Cancel upload selection edit" }));
  expect(actions.cancelEdit).toHaveBeenCalledWith(state.view);
});

it("keeps staged Upload identities and cards visible through Save after a directory refresh", () => {
  const controller = createJobUploadSetController();
  controller.completeRead(controller.beginRead(scope)!, scope, [refs[0]!]);
  const observed = controller.read().view;
  if (observed.status !== "ready") throw new Error("Expected observed attachments.");
  controller.beginEdit(observed, scope);
  const draft = controller.read().view;
  if (draft.status !== "editing") throw new Error("Expected editable attachments.");
  controller.attach(draft, scope, upload);
  const edited = controller.read().view;
  if (edited.status !== "editing") throw new Error("Expected staged attachments.");
  const directory: UploadDirectoryState = { status: "success", scope, consumedCursors: [],
    page: { uploads: [], nextCursor: null } };
  const show = () => <>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={directory} identityColorKey={0}
      job={job} state={controller.read()} commands={commands()} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job} jobUploadSet={controller.read()}
      jobUploadCommands={commands()} ready state={directory} scope={scope} commands={{ read: vi.fn() }} />
  </>;
  const view = render(show());
  const summary = () => screen.getByRole("list", { name: "Selected uploads" }).textContent;
  const before = summary();
  const preparing = controller.beginReplace(edited, scope)!;
  for (const phase of ["preparing", "updating"]) {
    if (phase === "updating") controller.handoff(preparing, scope);
    view.rerender(show());
    expect(summary()).toBe(before);
    for (const ref of refs) {
      const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${ref} for this Job` });
      expect(checkbox.checked).toBe(true);
      expect(checkbox.disabled).toBe(true);
      expect(checkbox.getAttribute("aria-busy")).toBe("true");
    }
  }
});

it("allows restoring an off-page removal without inventing Upload metadata", () => {
  const actions = commands();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [refs[0]!], additions: [], removals: [refs[0]!]
  } };
  render(<ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
    state={{ status: "idle" }} scope={scope} commands={{ read: vi.fn() }} />);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` });
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  expect(actions.restore).toHaveBeenCalledWith(state.view, job, refs[0]);
  expect(actions.attach).not.toHaveBeenCalled();
});

it("shows unconfirmed membership after a lost attachment response until a read confirms it", () => {
  const directory: UploadDirectoryState = { status: "success", scope, consumedCursors: [],
    page: { uploads: [upload], nextCursor: null } };
  const show = (state: JobUploadSetState) => <>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={directory} identityColorKey={0}
      job={job} state={state} commands={commands()} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job}
    jobUploadSet={state} jobUploadCommands={commands()} ready state={directory}
    scope={scope} commands={{ read: vi.fn() }} /></>;
  const view = render(show({ view: { status: "error", scope, message: "Response lost.", messagePlacement: "recovery" },
    recovery: recovery() }));
  expect(screen.getByText("Selection unconfirmed")).toBeTruthy();
  expect(screen.getAllByText("Response lost.")).toHaveLength(1);
  expect(screen.queryByRole("checkbox")).toBeNull();
  view.rerender(show({ view: { status: "error", scope, message: "Readback unavailable.", messagePlacement: "inline" },
    recovery: recovery() }));
  expect(screen.getByText("Response lost.")).toBeTruthy();
  expect(screen.getByText("Readback unavailable.")).toBeTruthy();
  view.rerender(show({ view: { status: "ready", scope, uploadRefs: [upload.uploadRef] }, recovery: null }));
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
  expect(checkbox.checked).toBe(true);
  expect(checkbox.disabled).toBe(true);
});

it("retains recovery without a displayed Job and does not mark another Job's read unconfirmed", () => {
  const actions = commands();
  const state: JobUploadSetState = {
    view: { status: "ready", scope, uploadRefs: [refs[0]!] },
    recovery: recovery({ ...scope, jobRef: requireJobRef("other Job", "job:other") })
  };
  render(<>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }} identityColorKey={0} job={undefined} state={state} commands={actions} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
      state={{ status: "idle" }} scope={scope} commands={{ read: vi.fn() }} />
  </>);
  expect(screen.getByText("Previous Job’s attachment update unconfirmed")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit upload selection" })).toBeNull();
  expect(screen.queryByText("Selection unconfirmed")).toBeNull();
  const membership = screen.getByRole<HTMLInputElement>("checkbox");
  expect(membership.checked).toBe(true);
  expect(membership.disabled).toBe(true);
});

it("keeps a same-Job recovery heading when another user must restore the original signing identity", () => {
  render(<ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }} identityColorKey={0}
    job={job} state={{ view: { status: "idle" }, recovery: recovery({ ...scope, principalRef: principalRef("principal:original") }) }} commands={commands()} ready />);
  expect(screen.getByText("Attachment update unconfirmed")).toBeTruthy();
  expect(screen.queryByText(/Previous Job/)).toBeNull();
});

it("updates Save admission when a staged Upload is finalized after the Job opens", () => {
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [], additions: [{ ...upload, contentHash: null, finalizedAt: null }], removals: []
  } };
  const openJob = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "open" }))!;
  const show = (uploads: UploadDirectoryState) => <>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={uploads} identityColorKey={0} job={openJob} state={state} commands={commands()} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} job={openJob} jobUploadSet={state} jobUploadCommands={commands()}
      ready state={uploads} scope={scope} commands={{ read: vi.fn() }} />
  </>;
  const view = render(show({ status: "idle" }));
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" });
  expect(save.disabled).toBe(true);
  expect(save.title).toBe("Unselect unfinished uploads before saving changes to an open Job.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel upload selection edit" }).disabled).toBe(false);
  view.rerender(show({ status: "success", scope, consumedCursors: [],
    page: { uploads: [upload], nextCursor: null } }));
  expect(screen.queryByText("Not finalized")).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" }).disabled).toBe(false);
});

it("keeps the retained draft editable after reading a different saved selection", () => {
  const controller = createJobUploadSetController();
  const read = controller.beginRead(scope)!;
  controller.completeRead(read, scope, [refs[0]!]);
  const ready = controller.read().view;
  if (ready.status !== "ready") throw new Error("Expected ready.");
  controller.beginEdit(ready, scope);
  const draft = controller.read().view;
  if (draft.status !== "editing") throw new Error("Expected draft.");
  controller.attach(draft, scope, upload);
  const edited = controller.read().view;
  if (edited.status !== "editing") throw new Error("Expected draft.");
  const attempt = controller.handoff(controller.beginReplace(edited, scope)!, scope)!;
  controller.failReplace(attempt, scope, "Response lost.", true);
  const actions = commands();
  const show = () => <>
    <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }} identityColorKey={0}
      job={job} state={controller.read()} commands={actions} ready />
    <ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={vi.fn()}
      identityColorKey={0} job={job} jobUploadSet={controller.read()} jobUploadCommands={actions}
      ready state={{ status: "idle" }} scope={scope} commands={{ read: vi.fn() }} />
  </>;
  const view = render(show());
  expect(screen.queryByRole("button", { name: "Save upload selection" })).toBeNull();
  const refresh = controller.beginRead(scope)!;
  controller.completeRead(refresh, scope, []);
  view.rerender(show());
  const observed = controller.read().view;
  if (observed.status !== "ready") throw new Error("Expected observation.");
  controller.beginEdit(observed, scope);
  view.rerender(show());
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` }).disabled).toBe(false);
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` }).checked).toBe(true);
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" });
  expect(save.disabled).toBe(false);
  expect(actions.save).not.toHaveBeenCalled();
  fireEvent.click(save);
  expect(actions.save).toHaveBeenCalledWith(controller.read().view, job);
});


it.each(["refusal", "preparation", "later refusal", "repeated uncertainty"])("retains the latest attachment draft after %s without misattributing uncertainty", (scenario) => {
  const controller = createJobUploadSetController();
  const read = controller.beginRead(scope)!;
  controller.completeRead(read, scope, [refs[0]!]);
  const observed = controller.read().view;
  if (observed.status !== "ready") throw new Error("Expected observation.");
  controller.beginEdit(observed, scope);
  let draft = controller.read().view;
  if (draft.status !== "editing") throw new Error("Expected draft.");
  controller.attach(draft, scope, upload);
  draft = controller.read().view;
  if (draft.status !== "editing") throw new Error("Expected selected draft.");
  let attempt = controller.beginReplace(draft, scope)!;
  if (scenario !== "preparation") attempt = controller.handoff(attempt, scope)!;
  if (scenario === "later refusal" || scenario === "repeated uncertainty") {
    controller.failReplace(attempt, scope, "The first replacement response was lost.", true);
    const reread = controller.beginRead(scope)!;
    controller.completeRead(reread, scope, []);
    const ready = controller.read().view;
    if (ready.status !== "ready") throw new Error("Expected refreshed observation.");
    controller.beginEdit(ready, scope);
    const editing = controller.read().view;
    if (editing.status !== "editing") throw new Error("Expected retained draft.");
    controller.detach(editing, scope, refs[0]!);
    const changed = controller.read().view;
    if (changed.status !== "editing") throw new Error("Expected changed draft.");
    attempt = controller.handoff(controller.beginReplace(changed, scope)!, scope)!;
  }
  if (scenario === "repeated uncertainty") {
    controller.failReplace(attempt, scope, "The second replacement response was lost.", true);
    const reread = controller.beginRead(scope)!;
    controller.completeRead(reread, scope, []);
    const ready = controller.read().view;
    if (ready.status !== "ready") throw new Error("Expected refreshed observation.");
    controller.beginEdit(ready, scope);
    const editing = controller.read().view;
    if (editing.status !== "editing") throw new Error("Expected retained draft.");
    controller.restore(editing, scope, refs[0]!);
    const changed = controller.read().view;
    if (changed.status !== "editing") throw new Error("Expected third draft.");
    attempt = controller.handoff(controller.beginReplace(changed, scope)!, scope)!;
  }
  const message = scenario === "preparation" ? "Preparation failed. No update was sent." : "The API refused this replacement. No attachments changed in this request.";
  controller.failReplace(attempt, scope, message, false);
  const actions = commands();
  const show = () => <ColumnJobUploadSet selectedUpload={{ status: "idle" }} uploads={{ status: "idle" }} identityColorKey={0}
    job={job} state={controller.read()} commands={actions} ready />;
  const view = render(show());
  expect(screen.getByRole("alert").textContent).toBe(message);
  const retained = within(screen.getByRole("group", { name: "Retained attachment draft" }));
  expect(retained.getAllByRole("listitem").map(item => item.title)).toEqual(scenario === "later refusal" ? [refs[1]] : refs);
  const uncertain = screen.queryAllByRole("group", { name: "Unconfirmed attachment selection" });
  if (scenario === "later refusal" || scenario === "repeated uncertainty") {
    expect(uncertain).toHaveLength(scenario === "repeated uncertainty" ? 2 : 1);
    expect(within(uncertain[0]!).getAllByRole("listitem").map(item => item.title)).toEqual(refs);
    expect(uncertain[0]!.textContent).toContain("first replacement response was lost");
    if (scenario === "repeated uncertainty") {
      expect(within(uncertain[1]!).getAllByRole("listitem").map(item => item.title)).toEqual([refs[1]]);
      expect(uncertain[1]!.textContent).toContain("second replacement response was lost");
    }
  } else {
    expect(uncertain).toHaveLength(0);
    expect(screen.getByText("Attachment draft retained")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/outcome remains unknown|update unconfirmed/);
  }
  expect(screen.queryByRole("button", { name: "Save upload selection" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Load upload selection" }));
  expect(actions.read).toHaveBeenCalledWith(job);
  expect(actions.save).not.toHaveBeenCalled();
});

it("opens Upload details without changing attachment selection", () => {
  const onSelect = vi.fn();
  const actions = commands();
  render(<ColumnUploads selectedVisible selected={{ status: "idle" }} onSelect={onSelect}
    identityColorKey={0} scope={scope} ready job={job}
    state={{ status: "success", scope, consumedCursors: [], page: { uploads: [upload], nextCursor: null } }}
    commands={{ read: vi.fn() }} jobUploadSet={{ view: { status: "editing", scope, uploadRefs: [], additions: [], removals: [] }, recovery: null }}
    jobUploadCommands={actions} />);
  fireEvent.click(screen.getByRole("button", { name: `Show Upload ${upload.uploadRef}` }));
  expect(onSelect).toHaveBeenCalledWith({ scope, uploadRef: upload.uploadRef });
  expect(actions.attach).not.toHaveBeenCalled();
  expect(actions.detach).not.toHaveBeenCalled();
  onSelect.mockClear();
  fireEvent.click(screen.getByText("Attached"));
  expect(actions.attach).toHaveBeenCalledTimes(1);
  expect(onSelect).not.toHaveBeenCalled();
});

it("keeps an off-page selected Upload reachable while creation owns presentation selection", () => {
  const selected = { status: "success" as const, target: { scope, uploadRef: upload.uploadRef }, upload };
  const props = { selected, onSelect: vi.fn(), identityColorKey: 0, scope, ready: true, job: undefined,
    state: { status: "success" as const, scope, consumedCursors: [], page: { uploads: [], nextCursor: null } },
    commands: { read: vi.fn() }, jobUploadSet: { view: { status: "idle" as const }, recovery: null }, jobUploadCommands: commands() };
  const view = render(<ColumnUploads {...props} ready={false} selectedVisible={false} />);
  const card = screen.getByRole("button", { name: `Show Upload ${upload.uploadRef}` });
  expect(card.getAttribute("aria-pressed")).toBe("false");
  expect((card as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText(upload.description)).toBeTruthy();
  fireEvent.click(card);
  expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(selected.target);
  view.rerender(<ColumnUploads {...props} ready={false} selectedVisible />);
  expect(card.getAttribute("aria-pressed")).toBe("true");
});


it("shows attachment membership only with a selected Job, including outside editing", () => {
  const show = (selectedJob: typeof job | undefined, uploadRefs = [upload.uploadRef], editing = false) => <ColumnUploads selectedVisible
    selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} scope={scope} ready
    job={selectedJob} state={{ status: "success", scope, consumedCursors: [],
      page: { uploads: [upload], nextCursor: null } }} commands={{ read: vi.fn() }}
    jobUploadSet={{ view: editing ? { status: "editing", scope, uploadRefs, additions: [], removals: [] }
      : { status: "ready", scope, uploadRefs }, recovery: null }} jobUploadCommands={commands()} />;
  const view = render(show(undefined));
  expect(screen.queryByText("Attached")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  view.rerender(show(job));
  expect(screen.getByText("Attached")).toBeTruthy();
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
  expect(checkbox.checked).toBe(true);
  expect(checkbox.disabled).toBe(true);
  expect(screen.queryByText("Use this upload")).toBeNull();
  view.rerender(show(job, []));
  expect(screen.queryByText("Attached")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  view.rerender(show(job, [], true));
  expect(screen.getByText("Attached")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
  expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(false);
  view.rerender(show(undefined));
  expect(screen.queryByText("Attached")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});


it("shows a pending attachment read as loading rather than unknown on Upload cards", () => {
  const show = (view: JobUploadSetState["view"]) => <ColumnUploads selectedVisible
    selected={{ status: "idle" }} onSelect={vi.fn()} identityColorKey={0} scope={scope} ready
    job={job} state={{ status: "success", scope, consumedCursors: [],
      page: { uploads: [upload], nextCursor: null } }} commands={{ read: vi.fn() }}
    jobUploadSet={{ view, recovery: null }} jobUploadCommands={commands()} />;
  const view = render(show({ status: "reading", scope }));
  expect(view.container.querySelector('[data-status-mark="progress"]')).not.toBeNull();
  expect(view.container.querySelector('[data-status-mark="unknown"]')).toBeNull();
  view.rerender(show({ status: "ready", scope, uploadRefs: [upload.uploadRef] }));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  expect(view.container.querySelector('[data-status-mark="progress"]')).toBeNull();
  view.rerender(show({ status: "reading", scope: { ...scope, jobRef: requireJobRef("Other Job", "job:other") } }));
  expect(view.container.querySelector('[data-status-mark="unknown"]')).not.toBeNull();
  expect(view.container.querySelector('[data-status-mark="progress"]')).toBeNull();
});
