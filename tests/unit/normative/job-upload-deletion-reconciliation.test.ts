import { describe, expect, it } from "vitest";
import { createJobUploadSetController } from "../../../src/features/workspace/job-upload-set-controller";
import { jobUploadSetIntendedRefs } from "../../../src/features/workspace/job-upload-set-state";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha"), jobRef: requireJobRef("test", "job:one") };
const uploads = ["a", "b", "c"].map(hex => parseUploadMetadata({ upload_ref: `upload:sha256:${hex.repeat(64)}`,
  project_ref: scope.projectRef, creator_ref: scope.principalRef, description: hex, byte_length: 3,
  created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!);
const [gone, retained, added] = uploads;
function setup() {
  const controller = createJobUploadSetController();
  controller.completeRead(controller.beginRead(scope)!, scope, [gone!.uploadRef, retained!.uploadRef]);
  return controller;
}

describe("confirmed Upload deletion in cached Job membership", () => {
  it("removes only the deleted ref and rejects a late membership read", () => {
    const c = setup();
    const old = c.beginRead(scope)!;
    c.observeUploadDeletion(scope, gone!.uploadRef);
    expect(c.read().view).toMatchObject({ status: "ready", uploadRefs: [retained!.uploadRef] });
    const reconciled = c.read();
    c.completeRead(old, scope, [gone!.uploadRef, retained!.uploadRef]);
    expect(c.read()).toBe(reconciled);
  });

  it("preserves unrelated additions and removals in a local draft", () => {
    const c = setup();
    let ready = c.read().view;
    if (ready.status !== "ready") throw new Error("Expected ready membership.");
    c.beginEdit(ready, scope);
    let edit = c.read().view;
    if (edit.status !== "editing") throw new Error("Expected editable membership.");
    c.attach(edit, scope, added!);
    edit = c.read().view;
    if (edit.status !== "editing") throw new Error("Expected editable membership.");
    c.detach(edit, scope, retained!.uploadRef);
    c.observeUploadDeletion(scope, gone!.uploadRef);
    const actual = c.read().view;
    if (actual.status !== "editing") throw new Error("Expected preserved edit.");
    expect(actual.uploadRefs).toEqual([retained!.uploadRef]);
    expect(actual.removals).toEqual([retained!.uploadRef]);
    expect(actual.additions).toEqual([added]);
    expect(jobUploadSetIntendedRefs(actual)).toEqual([added!.uploadRef]);
  });

  it("ignores deletion evidence from another credential scope", () => {
    const c = setup(); const before = c.read();
    c.observeUploadDeletion({ ...scope, credentialRevision: 2 }, gone!.uploadRef);
    expect(c.read()).toBe(before);
  });

  it.each([1, 2])("keeps recovery evidence intact across credential revision %s while filtering restored drafts", revision => {
    const c = setup();
    const ready = c.read().view;
    if (ready.status !== "ready") throw new Error("Expected membership.");
    c.beginEdit(ready, scope);
    const edit = c.read().view;
    if (edit.status !== "editing") throw new Error("Expected edit.");
    c.attach(edit, scope, added!);
    const changed = c.read().view;
    if (changed.status !== "editing") throw new Error("Expected changed edit.");
    const preparing = c.beginReplace(changed, scope)!;
    const running = c.handoff(preparing, scope)!;
    c.failReplace(running, scope, "Response lost", true);
    const currentScope = { ...scope, credentialRevision: revision };
    c.completeRead(c.beginRead(currentScope)!, currentScope, [gone!.uploadRef, retained!.uploadRef]);
    const history = c.read().recovery!;
    c.observeUploadDeletion(currentScope, gone!.uploadRef);
    expect(c.read().recovery?.attempt).toBe(history.attempt);
    expect(c.read().recovery?.uncertainties).toBe(history.uncertainties);
    expect(c.read().recovery?.observed).toBe(history.observed);
    const observed = c.read().view;
    if (observed.status !== "ready") throw new Error("Expected reconciled membership.");
    c.beginEdit(observed, currentScope);
    const restored = c.read().view;
    if (restored.status !== "editing") throw new Error("Expected restored edit.");
    expect(jobUploadSetIntendedRefs(restored)).toEqual([retained!.uploadRef, added!.uploadRef]);
    const revised = c.beginReplace(restored, currentScope)!;
    c.failReplace(revised, currentScope, "Not sent", false);
    expect(c.read().recovery?.deletedUploadRefs).toEqual([gone!.uploadRef]);
  });

  it.each(["preparing", "updating"] as const)("does not strand or rewrite an interrupted %s attempt", phase => {
    const c = setup(); const ready = c.read().view;
    if (ready.status !== "ready") throw new Error("Expected ready membership.");
    c.beginEdit(ready, scope);
    const edit = c.read().view;
    if (edit.status !== "editing") throw new Error("Expected edit.");
    c.attach(edit, scope, added!);
    const changed = c.read().view;
    if (changed.status !== "editing") throw new Error("Expected edit.");
    const preparing = c.beginReplace(changed, scope)!;
    const attempt = phase === "updating" ? c.handoff(preparing, scope)! : preparing;
    c.observeUploadDeletion(scope, gone!.uploadRef);
    expect(c.read().view).toMatchObject({ status: "error", uploadRefs: [retained!.uploadRef] });
    expect(c.read().recovery?.attempt).toBe(attempt);
    expect(c.read().recovery?.latestAttemptOutcome).toBe(phase === "updating" ? "unconfirmed" : "known");
    c.completeReplace(attempt, scope, [gone!.uploadRef, added!.uploadRef]);
    expect(c.read().view).toMatchObject({ status: "error", uploadRefs: [retained!.uploadRef] });
  });

  it.each(["preparing", "updating"] as const)("leaves an unrelated %s save untouched", phase => {
    const c = setup(); const ready = c.read().view;
    if (ready.status !== "ready") throw new Error("Expected ready membership.");
    c.beginEdit(ready, scope);
    const edit = c.read().view;
    if (edit.status !== "editing") throw new Error("Expected edit.");
    c.detach(edit, scope, retained!.uploadRef);
    const changed = c.read().view;
    if (changed.status !== "editing") throw new Error("Expected changed edit.");
    const preparing = c.beginReplace(changed, scope)!;
    const attempt = phase === "updating" ? c.handoff(preparing, scope)! : preparing;
    const before = c.read();
    c.observeUploadDeletion(scope, added!.uploadRef);
    expect(c.read()).toBe(before);
    expect(c.read().view).toBe(attempt);
  });
});
