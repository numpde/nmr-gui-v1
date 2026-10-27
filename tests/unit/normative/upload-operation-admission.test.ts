import { expect, it } from "vitest";
import { uploadDeletionIsBlocked, uploadDescriptionBlocksRead } from "../../../src/features/workspace/upload-operation-admission";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadMetadata } from "../../../src/api/upload-metadata";

const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:alpha", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
const base = { uploadRef: target.uploadRef, description: "Saved" } as UploadMetadata;

it("keeps deletion blocked by uncertainty after replacing the same user's credential", () => {
  const conflicts = { description: { status: "unconfirmed" as const, target, base, description: "Attempted", message: "The save is unconfirmed." },
    download: { status: "idle" as const }, transfer: { status: "idle" as const }, selectionEditing: false };
  expect(uploadDeletionIsBlocked({ ...target, scope: { ...target.scope, credentialRevision: 2 } }, conflicts)).toBe(true);
  expect(uploadDeletionIsBlocked({ ...target, scope: { ...target.scope, apiOrigin: "https://other.test" } }, conflicts)).toBe(false);
});

it("allows the point read needed to resolve uncertainty, but not a read racing the active save", () => {
  const attempt = { target, base, description: "Attempted" };
  expect(uploadDescriptionBlocksRead({ ...attempt, status: "running" }, target)).toBe(true);
  expect(uploadDescriptionBlocksRead({ ...attempt, status: "unconfirmed", message: "The save is unconfirmed." }, target)).toBe(false);
});
