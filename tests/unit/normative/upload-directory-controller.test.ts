import { uploadDirectoryPageTarget } from "../../../src/features/workspace/upload-directory-state";
import { describe, expect, it } from "vitest";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import type { UploadListCursor } from "../../../src/api/upload-contract";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";

const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
const cursor = "YWJj" as UploadListCursor;
const success = (nextCursor: UploadListCursor | null) => ({
  status: "success" as const, response: { uploads: [], nextCursor }
});

describe("Upload directory ownership", () => {
  it("retains the accepted page when a continuation repeats an Upload", () => {
    const upload = parseUploadMetadata({
      upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
      creator_ref: scope.principalRef, description: "", byte_length: 3,
      created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null
    })!;
    const controller = createUploadDirectoryController();
    controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, {
      status: "success", response: { uploads: [upload], nextCursor: cursor }
    });
    const attempt = controller.beginRead(scope, uploadDirectoryPageTarget(controller.read())!)!;
    controller.completeRead(attempt, scope, {
      status: "success", response: { uploads: [upload], nextCursor: null }
    });
    expect(controller.read()).toMatchObject({ status: "error", page: { uploads: [upload] } });
  });

  it("rejects old Project responses and detached controls", () => {
    const controller = createUploadDirectoryController();
    const attempt = controller.beginRead(scope, refreshTarget(scope))!;
    const other = { ...scope, projectRef: projectRef("project:beta") };
    controller.reset();
    controller.completeRead(attempt, other, success(cursor));
    expect(controller.read()).toEqual({ status: "idle" });
    expect(controller.beginRead(other, refreshTarget(scope))).toBeUndefined();
  });

  it("rejects repeated continuation controls and cursor cycles", () => {
    const controller = createUploadDirectoryController();
    controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, success(cursor));
    const page = uploadDirectoryPageTarget(controller.read())!;
    const attempt = controller.beginRead(scope, page)!;
    expect(controller.beginRead(scope, page)).toBeUndefined();
    controller.completeRead(attempt, scope, success(cursor));
    expect(controller.read()).toMatchObject({ status: "error" });
    controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, success(null));
    expect(controller.beginRead(scope, page)).toBeUndefined();
  });
});

it("reconciles detail observations without adding off-page rows or accepting older pagination", () => {
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "old", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, {
    status: "success", response: { uploads: [upload], nextCursor: cursor }
  });
  const changed = { ...upload, description: "current" };
  controller.observeMetadata(scope, changed);
  expect(controller.read()).toMatchObject({ page: { uploads: [changed] } });
  const continuation = controller.beginRead(scope, uploadDirectoryPageTarget(controller.read())!)!;
  expect(controller.observeMetadata(scope, changed)).toBeUndefined();
  expect(controller.read()).toBe(continuation);
  const replacement = controller.observeMetadata(scope, { ...changed, description: "newer" });
  expect(replacement).toBeDefined();
  expect(controller.read()).toMatchObject({ page: { uploads: [{ ...changed, description: "newer" }] } });
  controller.completeRead(continuation, scope, success(null));
  expect(controller.read()).toBe(replacement);
  controller.completeRead(replacement!, scope, { status: "invalid", message: "Replacement failed" });
  expect(controller.read()).toMatchObject({ status: "error", page: { uploads: [{ ...changed, description: "newer" }] } });
  const retried = controller.beginRead(scope, refreshTarget(scope))!;
  controller.completeRead(retried, scope, success(null));
  controller.observeMetadata(scope, changed);
  expect(controller.read()).toMatchObject({ page: { uploads: [] } });
});

it.each([false, true])("retains confirmed metadata after replacement publication fails; reentrant read: %s", reenter => {
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "old", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope,
    { status: "success", response: { uploads: [upload], nextCursor: cursor } });
  const old = controller.beginRead(scope, refreshTarget(scope))!;
  let triggered = false;
  let newer: typeof old | undefined;
  const unsubscribe = controller.subscribe(() => {
    if (triggered || controller.read().status !== "running") return;
    triggered = true;
    if (reenter) newer = controller.beginRefreshAfterMutation(scope);
    throw new Error("Subscriber failed");
  });
  expect(() => controller.observeMetadata(scope, { ...upload, description: "saved" })).toThrow("Subscriber failed");
  unsubscribe();
  expect(controller.read()).toMatchObject({ status: reenter ? "running" : "error", page: { uploads: [{ ...upload, description: "saved" }] } });
  if (reenter) expect(controller.read()).toBe(newer);
  controller.completeRead(old, scope, { status: "success", response: { uploads: [upload], nextCursor: null } });
  expect(controller.read()).toMatchObject({ page: { uploads: [{ ...upload, description: "saved" }] } });
  if (!reenter) expect(controller.beginRead(scope, refreshTarget(scope))).toBeDefined();
});
