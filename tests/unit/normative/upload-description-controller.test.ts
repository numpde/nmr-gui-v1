import { expect, it } from "vitest";
import { createUploadDescriptionController } from "../../../src/features/workspace/upload-description-controller";
import type { UploadDescriptionEdit } from "../../../src/features/workspace/upload-description-state";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadMetadata } from "../../../src/api/upload-metadata";
const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:alpha", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
const upload = { uploadRef: target.uploadRef, projectRef: target.scope.projectRef, description: "original" } as UploadMetadata;
function editing() {
  const controller = createUploadDescriptionController();
  controller.edit(target, upload);
  controller.change(controller.read() as UploadDescriptionEdit, "draft");
  return controller;
}
it("adopts a fresh description when the editor has no local changes", () => {
  const controller = createUploadDescriptionController();
  controller.edit(target, upload);
  controller.observe(target, { ...upload, description: "remote" });
  expect(controller.read()).toMatchObject({ description: "remote", base: { description: "remote" } });
});
it("preserves one draft and accepts changed saved metadata without replacing the draft", () => {
  const controller = editing();
  controller.edit({ ...target, uploadRef: "other" as typeof target.uploadRef }, upload);
  controller.observe(target, { ...upload, description: "remote" });
  expect(controller.read()).toMatchObject({ status: "editing", description: "draft", base: { description: "remote" } });
});
it("requires a current read after uncertainty before another save", () => {
  const controller = editing();
  const running = controller.handoff(controller.prepare(controller.read() as UploadDescriptionEdit)!)!;
  controller.interrupt();
  expect(controller.prepare(controller.read() as UploadDescriptionEdit)).toBeUndefined();
  controller.settle(running, { status: "success", httpStatus: 200, response: upload });
  expect(controller.read().status).toBe("unconfirmed");
  // A list request begun before Save may finish after the response is lost.
  controller.observeDirectory(target, upload);
  expect(controller.read().status).toBe("unconfirmed");
  expect(controller.prepare(controller.read() as UploadDescriptionEdit)).toBeUndefined();
  controller.observe({ ...target, scope: { ...target.scope, credentialRevision: 2 } }, upload);
  expect(controller.read()).toMatchObject({ status: "editing", description: "draft", target: { scope: { credentialRevision: 2 } } });
});
it("retains handed-off recovery through context changes but clears unsent drafts", () => {
  const controller = editing();
  controller.resetForContext();
  expect(controller.read().status).toBe("idle");
  controller.edit(target, upload);
  controller.change(controller.read() as UploadDescriptionEdit, "draft");
  controller.handoff(controller.prepare(controller.read() as UploadDescriptionEdit)!);
  controller.resetForContext();
  expect(controller.read()).toMatchObject({ status: "unconfirmed", target, description: "draft" });
});
