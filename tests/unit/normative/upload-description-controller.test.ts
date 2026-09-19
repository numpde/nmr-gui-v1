import { expect, it } from "vitest";
import { createUploadDescriptionController } from "../../../src/features/workspace/upload-description-controller";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadMetadata } from "../../../src/api/upload-metadata";
const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:alpha", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
const upload = { uploadRef: target.uploadRef, projectRef: target.scope.projectRef, description: "original" } as UploadMetadata;

it("reserves one operation slot until explicit read resolves uncertainty", () => {
  const controller = createUploadDescriptionController();
  const running = controller.handoff(controller.begin(target, upload, "attempted")!)!;
  controller.interrupt();
  const other = { ...target, uploadRef: `upload:sha256:${"b".repeat(64)}` as typeof target.uploadRef };
  expect(controller.begin(other, upload, "another edit")).toBeUndefined();
  controller.settle(running, { status: "success", httpStatus: 200, response: upload });
  expect(controller.read().status).toBe("unconfirmed");
  controller.observe(other, upload);
  expect(controller.read().status).toBe("unconfirmed");
  const reimported = { ...target, scope: { ...target.scope, credentialRevision: 2 } };
  controller.observe(reimported, { ...upload, description: "current saved value" });
  expect(controller.read()).toMatchObject({ status: "observed", description: "attempted",
    target: reimported, base: { description: "current saved value" } });
  expect(controller.begin(other, upload, "another edit")).toBeDefined();
});

it("invalidates preparation permanently but retains handed-off uncertainty across context changes", () => {
  const controller = createUploadDescriptionController();
  const preparation = controller.begin(target, upload, "attempted")!;
  controller.interrupt();
  expect(controller.handoff(preparation)).toBeUndefined();
  expect(controller.read().status).toBe("idle");
  controller.handoff(controller.begin(target, upload, "attempted")!);
  controller.resetForContext();
  expect(controller.read()).toMatchObject({ status: "unconfirmed", target, description: "attempted" });
});
