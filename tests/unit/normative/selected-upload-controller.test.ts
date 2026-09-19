import { expect, it } from "vitest";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import type { UploadMetadata, UploadRef } from "../../../src/api/upload-metadata";

const scope = { apiOrigin: "https://api.test", principalRef: "principal:owner", credentialRevision: 1,
  projectRef: "project:alpha" } as ProjectRequestScope;
const target = { scope, uploadRef: `upload:sha256:${"a".repeat(64)}` as UploadRef };
const upload = { uploadRef: target.uploadRef, projectRef: scope.projectRef, description: "saved" } as UploadMetadata;

it("keeps only the selected target and rejects old completions", () => {
  const controller = createSelectedUploadController();
  const first = controller.begin(target)!;
  const second = controller.begin({ ...target, uploadRef: `upload:sha256:${"b".repeat(64)}` as UploadRef })!;
  controller.complete(first, scope, { status: "success", response: upload });
  expect(controller.read()).toBe(second);
  expect(controller.read()).not.toHaveProperty("upload");
});
it("retains same-target metadata on failed refresh and admits only one pending read", () => {
  const controller = createSelectedUploadController();
  controller.complete(controller.begin(target)!, scope, { status: "success", response: upload });
  const refresh = controller.begin(target)!;
  expect(controller.begin(target)).toBeUndefined();
  controller.complete(refresh, scope, { status: "network-error", message: "Offline" });
  expect(controller.read()).toMatchObject({ status: "error", upload, message: "Offline" });
});
it.each([undefined, { ...scope, credentialRevision: 2 }, { ...scope, projectRef: "project:other" },
  { ...scope, principalRef: "principal:other" }, { ...scope, apiOrigin: "https://other.test" }])(
  "rejects settlement outside the original request scope %j", (currentScope) => {
    const controller = createSelectedUploadController();
    const attempt = controller.begin(target)!;
    controller.complete(attempt, currentScope as ProjectRequestScope | undefined, { status: "success", response: upload });
    expect(controller.read()).toBe(attempt);
    controller.reset();
    controller.complete(attempt, scope, { status: "success", response: upload });
    expect(controller.read()).toEqual({ status: "idle" });
  }
);
it("does not let a pending detail read restore a confirmed deleted Upload", () => {
  const controller = createSelectedUploadController();
  const attempt = controller.begin(target)!;
  controller.acceptDeletion(target);
  controller.complete(attempt, scope, { status: "success", response: upload });
  expect(controller.read()).toEqual({ status: "idle" });
});
it("leaves a different selected Upload intact when deletion completes", () => {
  const controller = createSelectedUploadController();
  const other = { ...target, uploadRef: `upload:sha256:${"b".repeat(64)}` as UploadRef };
  const attempt = controller.begin(other)!;
  controller.acceptDeletion(target);
  expect(controller.read()).toBe(attempt);
});
it("requires a new point observation after forgotten uncertainty across credential replacement", () => {
  const controller = createSelectedUploadController();
  const reimported = { ...target, scope: { ...scope, credentialRevision: 2 } };
  controller.complete(controller.begin(reimported)!, reimported.scope, { status: "success", response: upload });
  controller.requireRefresh(target);
  expect(controller.read()).toMatchObject({ status: "error", upload });
  controller.complete(controller.begin(reimported)!, reimported.scope, { status: "success", response: upload });
  expect(controller.read().status).toBe("success");
});
