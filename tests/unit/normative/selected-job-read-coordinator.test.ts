import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import type { JobListItem } from "../../../src/api/job-list";
import type { JobReadResult } from "../../../src/api/job-read";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { createSelectedJobReadCoordinator } from "../../../src/features/workspace/coordinators/selected-job-read-coordinator";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { createJobDirectoryController } from "../../../src/features/workspace/job-directory-controller";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { testJobSpecification } from "../helpers/job-specification";
import { projectRef, principalRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";

const scope = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
});
let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: principalRef(imported.principalRef)
  });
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
    state: "open"
  } as JobListItem;
}

function successResult(job = snapshot()): JobReadResult {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job,
      specification: testJobSpecification("selected Job")
    }
  };
}

function setup(result?: JobReadResult) {
  const selected = selectJobSnapshot(scope, snapshot())!;
  const controller = createJobDirectoryController({
    list: { status: "idle" },
    createdJobs: [],
    selected,
    detailRead: { status: "idle" }
  });
  const runtime = createSignedRequestRuntime();
  const begin = vi.fn(() => runtime.begin("job-read"));
  const observeJobSnapshot = vi.fn();
  const applyJobSelectionChange = vi.fn();
  const coordinator = createSelectedJobReadCoordinator({
    controller: {
      beginDetailRead: controller.beginDetailRead,
      beginDetailRefresh: controller.beginDetailRefresh,
      ownsDetailRead: controller.ownsDetailRead,
      recordDetailSuccess: controller.recordDetailSuccess,
      recordDetailFailure: controller.recordDetailFailure
    },
    signedRequests: {
      begin,
      executeRead: runtime.executeRead
    },
    signedRequestPreparer: {
      sign: vi.fn(async (input) => ({
        method: "GET",
        url: input.url,
        headers: {}
      } as Rfc9421SignedRequest<"GET", undefined>))
    },
    runJobRead: vi.fn(async () => result ?? successResult()),
    readCredential: () => result === undefined ? null : credential,
    readCurrentProjectScope: () => scope,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    credentialIsUsable: () => true,
    applyJobSelectionChange,
    observeJobSnapshot
  });
  return {
    coordinator,
    selected,
    begin,
    observeJobSnapshot,
    applyJobSelectionChange,
    runtime
  };
}

describe("SelectedJobReadCoordinator", () => {
  it("passes the initiating chain through an accepted asynchronous detail read", async () => {
    const test = setup(successResult());
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: vi.fn() });
    await test.coordinator.readExact(test.selected, chain);
    expect(test.applyJobSelectionChange).toHaveBeenCalledWith(expect.anything(), chain);
  });

  it("constructs without effects", () => {
    const test = setup();
    expect(test.begin).not.toHaveBeenCalled();
  });

  it("rejects a structural copy before request allocation", () => {
    const test = setup();
    test.coordinator.readExact({ ...test.selected });
    expect(test.begin).not.toHaveBeenCalled();
  });

  it("refreshes the currently selected Job identified by the exact target", async () => {
    const test = setup(successResult());

    test.coordinator.refreshTarget(test.selected.target);

    await vi.waitFor(() => expect(test.observeJobSnapshot).toHaveBeenCalledOnce());
  });

  it("does not publish a rejected detail response as an observation", async () => {
    const conflicting = {
      ...snapshot(),
      jobRef: requireJobRef(
        "conflicting Job",
        "job:22222222222222222222222222222222"
      )
    };
    const test = setup(successResult(conflicting));

    test.coordinator.readExact(test.selected);

    await vi.waitFor(() => {
      expect(test.runtime.readHistory()[0]?.snapshot.outcome).toBeDefined();
    });
    expect(test.observeJobSnapshot).not.toHaveBeenCalled();
  });
});
