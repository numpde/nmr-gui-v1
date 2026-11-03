import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requireJobRef } from "../../../src/api/job-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { isUploadRef, type UploadMetadata } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { jobUploadSetIntendedRefs, jobUploadSetObservedRefs } from "../../../src/features/workspace/job-upload-set-state";
import { createJobUploadSetController } from "../../../src/features/workspace/job-upload-set-controller";
import { createJobUploadSetCoordinator } from "../../../src/features/workspace/coordinators/job-upload-set-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { retainSelectedJobObservation, selectJobSnapshot, type SelectedJob } from "../../../src/features/workspace/selected-job-state";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

type Ports = Parameters<typeof createJobUploadSetCoordinator>[0];
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha"), jobRef: requireJobRef("test Job", "job:attachments") };
const refs = ["a", "b"].map((hex) => {
  const ref = `upload:sha256:${hex.repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test Upload reference.");
  return ref;
});
const upload = { uploadRef: refs[1]!, projectRef: scope.projectRef, creatorRef: scope.principalRef,
  description: "Visible file", byteLength: 3, createdAt: "2026-09-09T00:00:00Z",
  contentHash: `sha256:${"c".repeat(64)}`, finalizedAt: "2026-09-09T00:01:00Z" };

function fixture(state: "open" | "closed" | "cancelled" = "open", overrides: Partial<Ports> = {}) {
  const job = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state }))!;
  const controller = createJobUploadSetController();
  const signedRequests = createSignedRequestRuntime();
  const ports: Ports = {
    controller, signedRequests,
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readSelectedJob: () => job, readCredential: () => credential,
    readUploadDirectory: () => ({ status: "idle" }),
    credentialIsUsable: () => true, readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    armTabLocalRecovery: vi.fn(), reportCommitted: vi.fn(), reportDefinitiveFailure: vi.fn(),
    runJobUploadSetRead: vi.fn<Ports["runJobUploadSetRead"]>(async () => ({ status: "success", httpStatus: 200, response: [refs[0]!] })),
    runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => ({ status: "success", httpStatus: 200, response: refs })),
    ...overrides
  };
  const coordinator = createJobUploadSetCoordinator(ports);
  async function read() {
    coordinator.read(job);
    await vi.waitFor(() => expect(controller.read().view.status).toBe("ready"));
    const view = controller.read().view;
    if (view.status !== "ready") throw new Error("Expected attachment observation.");
    return view;
  }
  function edit(observed: Awaited<ReturnType<typeof read>>) {
    coordinator.beginEdit(observed, job);
    const draft = controller.read().view;
    if (draft.status !== "editing") throw new Error("Expected attachment draft.");
    return draft;
  }
  function attachAndSave(observed: Awaited<ReturnType<typeof read>>, item: UploadMetadata = upload) {
    coordinator.beginEdit(observed, job);
    let draft = controller.read().view;
    if (draft.status !== "editing") return;
    coordinator.attach(draft, job, item);
    draft = controller.read().view;
    if (draft.status === "editing") coordinator.save(draft, job);
  }
  return { ports, controller, signedRequests, coordinator, job, read, edit, attachAndSave };
}

it.each(["ordinary", "newer", "newer-and-throw"])("retires only the membership read superseded by deletion: %s", mode => {
  const f = fixture();
  f.controller.completeRead(f.controller.beginRead(scope)!, scope, refs);
  const old = f.controller.beginRead(scope)!;
  const oldRequest = f.signedRequests.begin("job-upload-set-read");
  let newer: typeof oldRequest | undefined;
  let published = false;
  const unsubscribe = f.controller.subscribe(() => {
    if (published || f.controller.read().view.status !== "ready") return;
    published = true;
    if (mode !== "ordinary") {
      f.controller.beginRead(scope);
      newer = f.signedRequests.begin("job-upload-set-read");
    }
    if (mode === "newer-and-throw") throw new Error("Membership publication failed");
  });
  try {
    const apply = () => f.coordinator.observeUploadDeletion({ scope, uploadRef: refs[0]! });
    if (mode === "newer-and-throw") expect(apply).toThrow("Membership publication failed"); else apply();
    expect(oldRequest.lease.signal.aborted).toBe(true);
    if (newer !== undefined) expect(newer.lease.signal.aborted).toBe(false);
    const accepted = f.controller.read();
    f.controller.completeRead(old, scope, refs);
    expect(f.controller.read()).toBe(accepted);
  } finally { unsubscribe(); f.signedRequests.cancelAll(); }
});

describe("Job attachment ownership and recovery", () => {
  it("reads a retained Job identity without admitting edits or conflicting identity reads", async () => {
    let selected: SelectedJob;
    const f = fixture("open", { readSelectedJob: () => selected });
    selected = retainSelectedJobObservation(f.job, scope)!;
    await f.coordinator.read(selected);
    const observed = f.controller.read().view;
    expect(observed).toMatchObject({ status: "ready", uploadRefs: [refs[0]] });
    if (observed.status !== "ready") throw new Error("Expected the retained Job’s attachments.");
    expect(f.coordinator.beginEdit(observed, selected)).toBe(false);
    expect(f.controller.read().view).toBe(observed);
    selected = { ...selected, observation: "conflicted" };
    await f.coordinator.read(selected);
    expect(f.ports.runJobUploadSetRead).toHaveBeenCalledTimes(1);
    expect(f.controller.read().view).toBe(observed);
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it("reports editing only when the current attachment observation was admitted", async () => {
    const f = fixture();
    const observation = await f.read();
    expect(f.coordinator.beginEdit(observation, f.job)).toBe(true);
    expect(f.controller.read().view.status).toBe("editing");
    expect(f.coordinator.beginEdit(observation, f.job)).toBe(false);
  });

  it("declines editing when Job authority was revoked", async () => {
    const credentialIsUsable = vi.fn(() => true);
    const f = fixture("open", { credentialIsUsable });
    const observation = await f.read();
    credentialIsUsable.mockReturnValue(false);
    expect(f.coordinator.beginEdit(observation, f.job)).toBe(false);
    expect(f.controller.read().view).toBe(observation);
  });

  it("retains the redacted reason for a denied attachment read", async () => {
    const f = fixture("open", { runJobUploadSetRead: vi.fn<Ports["runJobUploadSetRead"]>(async () => ({
      status: "authentication-failure", httpStatus: 401, problemSource: "problem-json",
      problem: { status: 401, title: "Authentication required", detail: `Access denied for ${scope.projectRef}` }
    })) });
    f.coordinator.read(f.job);
    await vi.waitFor(() => expect(f.controller.read().view.status).toBe("error"));
    const view = f.controller.read().view;
    if (view.status !== "error") throw new Error("Expected read failure.");
    expect(view.message).toContain("Authentication required");
    expect(view.message).not.toContain(scope.projectRef);
    expect(view.message).not.toContain("Read them again");
  });

  it("preserves off-page attachments and admits only one update from the observed set", async () => {
    const f = fixture();
    const observed = await f.read();
    f.attachAndSave(observed);
    f.attachAndSave(observed);
    await vi.waitFor(() => expect(f.controller.read().view.status).toBe("ready"));
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(f.ports.runJobUploadSetReplace).mock.calls[0]![0];
    expect(JSON.parse(sent.signedRequest.body)).toEqual({ upload_refs: refs });
    expect(f.controller.read().view).toMatchObject({ uploadRefs: refs });
    expect(f.ports.reportCommitted).toHaveBeenCalledOnce();
    expect(f.ports.reportDefinitiveFailure).not.toHaveBeenCalled();
  });

  it("reports a definitive rejection without claiming a save", async () => {
    const f = fixture("open", { runJobUploadSetReplace: vi.fn(async () => ({
      status: "rejected" as const, httpStatus: 403, message: "The API rejected the request (HTTP 403)."
    })) });
    f.attachAndSave(await f.read());
    await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
    expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledWith(expect.stringContaining("403"));
    expect(f.ports.reportCommitted).not.toHaveBeenCalled();
    expect(f.controller.read().recovery).toMatchObject({ attempt: { intended: refs, additions: [upload] }, uncertainties: [] });
    const observed = await f.read();
    const draft = f.edit(observed);
    expect(jobUploadSetIntendedRefs(draft)).toEqual(refs);
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledOnce();
    f.coordinator.save(draft, f.job);
    await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(2));
    expect(JSON.parse(vi.mocked(f.ports.runJobUploadSetReplace).mock.calls[1]![0].signedRequest.body)).toEqual({ upload_refs: refs });
  });

  it("reports a preparation failure without sending an update", async () => {
    const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
    const f = fixture("open", { preparer: { ...preparer,
      json: vi.fn(async () => { throw new Error("private signing detail"); })
    } });
    f.attachAndSave(await f.read());
    await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
    expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledWith(expect.stringContaining("No update was sent"));
    expect(f.ports.reportCommitted).not.toHaveBeenCalled();
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
    expect(f.controller.read().recovery).toMatchObject({ attempt: { intended: refs }, uncertainties: [] });
    const observed = await f.read();
    expect(jobUploadSetIntendedRefs(f.edit(observed))).toEqual(refs);
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it("stages additions and removals without sending, and Cancel restores the observation", async () => {
    const f = fixture();
    const observed = await f.read();
    const draft = f.edit(observed);
    f.coordinator.attach(draft, f.job, upload);
    let edited = f.controller.read().view;
    if (edited.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.detach(edited, f.job, refs[0]!);
    edited = f.controller.read().view;
    expect(edited).toMatchObject({ additions: [upload], removals: [refs[0]], uploadRefs: [refs[0]] });
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
    await f.coordinator.read(f.job);
    expect(f.ports.runJobUploadSetRead).toHaveBeenCalledTimes(1);
    expect(f.controller.read().view).toBe(edited);
    if (edited.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.cancelEdit(edited);
    expect(f.controller.read().view).toEqual(observed);
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it("removes and restores off-page membership without metadata, then saves one replacement", async () => {
    const f = fixture();
    let draft = f.edit(await f.read());
    f.coordinator.detach(draft, f.job, refs[0]!);
    let view = f.controller.read().view;
    if (view.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.restore(view, f.job, refs[0]!);
    view = f.controller.read().view;
    expect(view).toMatchObject({ additions: [], removals: [] });
    if (view.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.detach(view, f.job, refs[0]!);
    view = f.controller.read().view;
    if (view.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.attach(view, f.job, upload);
    view = f.controller.read().view;
    if (view.status !== "editing") throw new Error("Expected draft.");
    f.coordinator.save(view, f.job);
    f.coordinator.save(view, f.job);
    await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1));
    expect(JSON.parse(vi.mocked(f.ports.runJobUploadSetReplace).mock.calls[0]![0].signedRequest.body))
      .toEqual({ upload_refs: [refs[1]] });
  });

  it("discards local edits on a context change without inventing recovery", async () => {
    const f = fixture();
    const draft = f.edit(await f.read());
    f.coordinator.attach(draft, f.job, upload);
    const edited = f.controller.read().view;
    if (edited.status !== "editing") throw new Error("Expected draft.");
    f.controller.resetForContext();
    f.coordinator.save(edited, f.job);
    expect(f.controller.read()).toEqual({ view: { status: "idle" }, recovery: null });
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it.each(["current", "retained"] as const)("reconciles an unknown update through the same Job's %s identity without replay", async (observation) => {
    let selected: SelectedJob;
    const f = fixture("open", { readSelectedJob: () => selected, runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => ({
      status: "unconfirmed", message: "Response lost." })) });
    selected = f.job;
    const observed = await f.read();
    f.attachAndSave(observed);
    await vi.waitFor(() => expect(f.controller.read().recovery).not.toBeNull());
    f.attachAndSave(observed);
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    vi.mocked(f.ports.runJobUploadSetRead).mockResolvedValue({ status: "success", httpStatus: 200, response: refs });
    if (observation === "retained") selected = retainSelectedJobObservation(selected, scope)!;
    await f.coordinator.read(selected);
    expect(f.controller.read()).toMatchObject({ recovery: { observed: refs }, view: { uploadRefs: refs } });
    if (observation === "current") {
      const current = f.controller.read().view;
      if (current.status !== "ready") throw new Error("Expected current set.");
      const draft = f.edit(current);
      f.coordinator.save(draft, selected);
    }
    expect(f.ports.reportCommitted).not.toHaveBeenCalled();
    expect(f.ports.reportDefinitiveFailure).not.toHaveBeenCalled();
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
  });

  it("preserves a complete uncertain draft across a differing read and deliberate save", async () => {
    const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>()
      .mockResolvedValueOnce({ status: "unconfirmed", message: "Response lost." })
      .mockResolvedValueOnce({ status: "rejected", httpStatus: 403, message: "This replacement was refused." }) });
    f.attachAndSave(await f.read());
    await vi.waitFor(() => expect(f.controller.read().recovery).not.toBeNull());
    expect(f.controller.read().recovery).toMatchObject({ attempt: { intended: refs, additions: [upload] } });
    const concurrentRef = `upload:sha256:${"d".repeat(64)}`;
    if (!isUploadRef(concurrentRef)) throw new Error("Invalid fixture ref.");
    vi.mocked(f.ports.runJobUploadSetRead).mockResolvedValue({ status: "success", httpStatus: 200, response: [concurrentRef] });
    const current = await f.read();
    expect(f.controller.read().recovery).toMatchObject({ attempt: { intended: refs }, observed: [concurrentRef] });
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    let draft = f.edit(current);
    expect(jobUploadSetIntendedRefs(draft)).toEqual(refs);
    expect(jobUploadSetObservedRefs(f.controller.read(), scope)).toEqual([concurrentRef]);
    f.coordinator.restore(draft, f.job, concurrentRef);
    let changed = f.controller.read().view;
    if (changed.status !== "editing") throw new Error("Expected retained edit.");
    expect(jobUploadSetIntendedRefs(changed)).toEqual([...refs, concurrentRef]);
    f.coordinator.detach(changed, f.job, concurrentRef);
    changed = f.controller.read().view;
    if (changed.status !== "editing") throw new Error("Expected retained edit.");
    f.coordinator.cancelEdit(changed);
    const cancelled = f.controller.read().view;
    expect(cancelled).toMatchObject({ status: "ready", uploadRefs: [concurrentRef] });
    if (cancelled.status !== "ready") throw new Error("Expected observed set.");
    draft = f.edit(cancelled);
    expect(jobUploadSetIntendedRefs(draft)).toEqual(refs);
    f.coordinator.detach(draft, f.job, refs[0]!);
    const modified = f.controller.read().view;
    if (modified.status !== "editing") throw new Error("Expected modified retained draft.");
    f.coordinator.save(modified, f.job);
    await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(2));
    expect(JSON.parse(vi.mocked(f.ports.runJobUploadSetReplace).mock.calls[1]![0].signedRequest.body))
      .toEqual({ upload_refs: [refs[1]] });
    await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
    expect(f.controller.read().recovery).toMatchObject({ message: "This replacement was refused.", attempt: { intended: [refs[1]] },
      uncertainties: [{ message: "Response lost.", intended: refs }] });
    expect(f.controller.read().recovery).not.toHaveProperty("observed");
    const reread = await f.read();
    expect(jobUploadSetIntendedRefs(f.edit(reread))).toEqual([refs[1]]);
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(2);
  });

  it("retains the original Job recovery authority across context changes and ignores late success", async () => {
    let settle!: (result: Awaited<ReturnType<Ports["runJobUploadSetReplace"]>>) => void;
    const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(() => new Promise((resolve) => { settle = resolve; })) });
    f.attachAndSave(await f.read());
    await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1));
    f.signedRequests.cancelAll();
    f.controller.resetForContext();
    const retained = f.controller.read();
    expect(retained).toMatchObject({ view: { status: "idle" }, recovery: { scope } });
    settle({ status: "success", httpStatus: 200, response: refs });
    await Promise.resolve();
    expect(f.controller.read()).toBe(retained);
    expect(f.ports.reportCommitted).not.toHaveBeenCalled();
    expect(f.ports.reportDefinitiveFailure).not.toHaveBeenCalled();
    const other = { ...scope, jobRef: requireJobRef("other Job", "job:other") };
    const attempt = f.controller.beginRead(other)!;
    f.controller.completeRead(attempt, other, []);
    expect(f.controller.read().recovery).toBe(retained.recovery);
    await f.read();
    expect(f.controller.read().recovery).toMatchObject({ observed: [refs[0]] });
  });

  it("does not invent an uncertain update when preparation was interrupted", async () => {
    const f = fixture();
    f.attachAndSave(await f.read());
    expect(f.controller.read().view.status).toBe("preparing");
    f.signedRequests.cancelAll();
    f.controller.resetForContext();
    await Promise.resolve();
    expect(f.controller.read()).toMatchObject({ view: { status: "idle" }, recovery: { attempt: { intended: refs }, uncertainties: [] } });
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it("rechecks pending additions if the Job opens before Save", async () => {
    let selected: SelectedJob | undefined;
    const f = fixture("closed", { readSelectedJob: () => selected });
    selected = f.job;
    const draft = f.edit(await f.read());
    f.coordinator.attach(draft, f.job, { ...upload, contentHash: null, finalizedAt: null });
    const edited = f.controller.read().view;
    if (edited.status !== "editing") throw new Error("Expected draft.");
    selected = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "open" }))!;
    f.coordinator.save(edited, selected);
    expect(f.controller.read().view).toBe(edited);
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it.each([
    ["current directory", scope, true],
    ["another API", { ...scope, apiOrigin: "https://other.example.test" }, false],
    ["another user", { ...scope, principalRef: requirePrincipalRef("other user", "principal:other") }, false],
    ["another Project", { ...scope, projectRef: projectRef("project:other") }, false],
    ["old credential", { ...scope, credentialRevision: 0 }, false]
  ] as const)("uses finalization from %s when saving a draft after the Job opens", async (_name, directoryScope, allowed) => {
    let selected: SelectedJob | undefined;
    const f = fixture("closed", { readSelectedJob: () => selected,
      readUploadDirectory: () => ({ status: "success", scope: directoryScope, consumedCursors: [],
        page: { uploads: [upload], nextCursor: null } }) });
    selected = f.job;
    const draft = f.edit(await f.read());
    f.coordinator.attach(draft, f.job, { ...upload, contentHash: null, finalizedAt: null });
    const edited = f.controller.read().view;
    if (edited.status !== "editing") throw new Error("Expected draft.");
    selected = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "open" }))!;
    f.coordinator.save(edited, selected);
    if (allowed) {
      await vi.waitFor(() => expect(f.controller.read().view.status).toBe("ready"));
      expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    } else {
      expect(f.controller.read().view).toBe(edited);
      expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["open", true, false], ["closed", true, true], ["cancelled", false, false]
  ] as const)("admits attachment on %s Job with pending=%s: %s", async (state, pending, admitted) => {
    const f = fixture(state);
    const observed = await f.read();
    f.attachAndSave(observed, pending ? { ...upload, contentHash: null, finalizedAt: null } : upload);
    if (admitted) await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1));
    else {
      expect(f.controller.read().view).toMatchObject({ uploadRefs: observed.uploadRefs });
      expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
    }
  });
});


it("redacts API-echoed attachment identifiers in both the form and failure toast", async () => {
  const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => ({
    status: "rejected", httpStatus: 400,
    message: `The request must contain upload_refs. ${credential.credentialId} ${scope.jobRef} ${refs[1]}`
  })) });
  f.attachAndSave(await f.read());
  await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
  const message = vi.mocked(f.ports.reportDefinitiveFailure).mock.calls[0]![0];
  expect(message).toContain("request must contain upload_refs");
  const view = f.controller.read().view;
  expect(view.status).toBe("error");
  for (const secret of [credential.credentialId, scope.jobRef, refs[1]!]) {
    expect(message).not.toContain(secret);
    if (view.status === "error") expect(view.message).not.toContain(secret);
  }
});


it("retains each uncertain attachment selection when a newer draft is refused", async () => {
  const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>()
    .mockResolvedValueOnce({ status: "unconfirmed", message: "First response lost." })
    .mockResolvedValueOnce({ status: "unconfirmed", message: "Second response lost." })
    .mockResolvedValueOnce({ status: "rejected", httpStatus: 403, message: "Third request refused." }) });
  f.attachAndSave(await f.read());
  await vi.waitFor(() => expect(f.controller.read().view.status).toBe("error"));
  let draft = f.edit(await f.read());
  f.coordinator.detach(draft, f.job, refs[0]!);
  let changed = f.controller.read().view;
  if (changed.status !== "editing") throw new Error("Expected second draft.");
  f.coordinator.save(changed, f.job);
  await vi.waitFor(() => expect(f.controller.read().view.status).toBe("error"));
  draft = f.edit(await f.read());
  f.coordinator.restore(draft, f.job, refs[0]!);
  changed = f.controller.read().view;
  if (changed.status !== "editing") throw new Error("Expected third draft.");
  f.coordinator.save(changed, f.job);
  await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
  expect(f.controller.read().recovery).toMatchObject({ attempt: { intended: refs }, uncertainties: [
    { message: "First response lost.", intended: refs }, { message: "Second response lost.", intended: [refs[1]] }
  ] });
});


it("does not send an upload update if cancellation arrives during signing", async () => {
  let selected: SelectedJob;
  const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const f = fixture("open", { readSelectedJob: () => selected, preparer: {
    ...preparer,
    json: async input => { await waiting; return preparer.json(input); }
  } });
  selected = f.job;
  f.attachAndSave(await f.read());
  selected = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "cancelled" }))!;
  release();
  await vi.waitFor(() => expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledOnce());
  expect(f.ports.reportDefinitiveFailure).toHaveBeenCalledWith(expect.stringContaining("No upload-selection update was sent"));
  expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  expect(f.ports.armTabLocalRecovery).not.toHaveBeenCalled();
  expect(f.controller.read().recovery?.uncertainties).toEqual([]);
});

it("settles a dispatched upload update even when cancellation is observed", async () => {
  let selected: SelectedJob;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const f = fixture("open", {
    readSelectedJob: () => selected,
    runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => {
      await waiting;
      return { status: "success", httpStatus: 200, response: refs };
    })
  });
  selected = f.job;
  f.attachAndSave(await f.read());
  await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledOnce());
  selected = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "cancelled" }))!;
  release();
  await vi.waitFor(() => expect(f.ports.reportCommitted).toHaveBeenCalledOnce());
  expect(f.controller.read().view.status).toBe("ready");
});

it("retains observed attachments during an equal or failed reread", () => {
  const controller = createJobUploadSetController();
  const first = controller.beginRead(scope)!;
  controller.completeRead(first, scope, refs);
  const refresh = controller.beginRead(scope)!;
  expect(jobUploadSetObservedRefs(controller.read(), scope)).toBe(refs);
  controller.completeRead(refresh, scope, [...refs]);
  expect(jobUploadSetObservedRefs(controller.read(), scope)).toBe(refs);
  const failed = controller.beginRead(scope)!;
  controller.failRead(failed, scope, "Request failed");
  expect(jobUploadSetObservedRefs(controller.read(), scope)).toBe(refs);
});
