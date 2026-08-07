import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import type { JobListItem } from "../../../src/api/job-list";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { createSelectedJobReadCoordinator } from "../../../src/features/workspace/coordinators/selected-job-read-coordinator";
import { createJobDirectoryController } from "../../../src/features/workspace/job-directory-controller";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { projectRef, principalRef } from "../helpers/public-api-refs";

const scope = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
});

function snapshot(): JobListItem {
  return {
    submitterRef: scope.principalRef,
    analysisKindRef: "analysis_kind:test",
    createdAt: "2026-08-01T00:00:00Z",
    description: requireJobDescription("description", "Selected Job"),
    jobRef: requireJobRef("test Job", "job:11111111111111111111111111111111"),
    operationRef: requireOperationRef("test operation", "operation:11111111-1111-4111-8111-111111111111"),
    projectRef: scope.projectRef,
    requestFingerprint: `sha256:${"1".repeat(64)}`,
    specificationFingerprint: `sha256:${"2".repeat(64)}`,
    state: "submitted"
  } as JobListItem;
}

function setup() {
  const selected = selectJobSnapshot(scope, snapshot())!;
  const controller = createJobDirectoryController({
    list: { status: "idle" },
    selected,
    detailRead: { status: "idle" }
  });
  const runtime = createSignedRequestRuntime();
  const begin = vi.fn(() => runtime.begin("job-read"));
  const coordinator = createSelectedJobReadCoordinator({
    controller,
    signedRequests: {
      begin,
      executeRead: runtime.executeRead
    },
    signedRequestPreparer: {
      sign: vi.fn(async () => {
        throw new Error("unused signer");
      })
    },
    runJobRead: vi.fn(async () => {
      throw new Error("unused runner");
    }),
    readCredential: () => null,
    readCurrentProjectScope: () => scope,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    credentialIsUsable: () => true,
    applyJobSelectionChange: vi.fn()
  });
  return { coordinator, selected, begin };
}

describe("SelectedJobReadCoordinator", () => {
  it("constructs without effects", () => {
    const test = setup();
    expect(test.begin).not.toHaveBeenCalled();
  });

  it("rejects a structural copy before request allocation", () => {
    const test = setup();
    test.coordinator.readExact({ ...test.selected });
    expect(test.begin).not.toHaveBeenCalled();
  });
});
