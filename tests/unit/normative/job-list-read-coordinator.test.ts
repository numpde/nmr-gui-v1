import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { JobListResult } from "../../../src/api/job-list";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import {
  createJobListReadCoordinator,
  type JobListReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/job-list-read-coordinator";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { createJobDirectoryController } from "../../../src/features/workspace/job-directory-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
} satisfies ProjectRequestScope;

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: principalRef(imported.principalRef)
  });
});

function result(): Extract<JobListResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: scope.projectRef,
      jobs: [],
      nextCursor: null
    }
  };
}

function signedGet(
  url: string
): Rfc9421SignedRequest<"GET", undefined> {
  return { method: "GET", url, headers: {} } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function createHarness(rejectAdmission = false) {
  const controller = createJobDirectoryController();
  const runtime = createSignedRequestRuntime();
  const order: string[] = [];
  const beginListRead = vi.fn((
    currentScope: Parameters<typeof controller.beginListRead>[0],
    target: Parameters<typeof controller.beginListRead>[1]
  ) => {
    order.push("semantic");
    if (rejectAdmission) return undefined;
    return controller.beginListRead(currentScope, target);
  });
  const begin = vi.fn(() => {
    order.push("request");
    return runtime.begin("job-list");
  });
  const executeRead = (
    options: Parameters<JobListReadCoordinatorPorts["requests"]["executeRead"]>[0]
  ) => runtime.executeRead(options);
  const sign = vi.fn(async (input: Parameters<JobListReadCoordinatorPorts["signedRequestPreparer"]["sign"]>[0]) => signedGet(input.url));
  const runJobList = vi.fn(async () => result());
  const applyJobListSettlement = vi.fn();
  const ports = {
    controller: {
      beginListRead,
      ownsListRead: controller.ownsListRead,
      completeListRead: controller.completeListRead
    },
    requests: { begin, executeRead },
    signedRequestPreparer: { sign },
    runJobList,
    readJobList: () => controller.read().list,
    readJobDescriptionUpdate: () => ({ status: "idle" as const }),
    readCurrentProjectScope: () => scope,
    readCredential: () => credential,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    credentialIsUsable: () => true,
    applyJobListSettlement
  } satisfies JobListReadCoordinatorPorts;
  return {
    coordinator: createJobListReadCoordinator(ports),
    order,
    beginListRead,
    begin,
    sign,
    runJobList,
    applyJobListSettlement,
    controller
  };
}

describe("Job-list read coordinator", () => {
  it("constructs without reading state or allocating effects", () => {
    const harness = createHarness();
    expect(Object.isFrozen(harness.coordinator)).toBe(true);
    expect(harness.beginListRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
  });

  it("admits semantic state before allocating the exact request", async () => {
    const harness = createHarness();
    harness.coordinator.refresh();

    expect(harness.order).toEqual(["semantic", "request"]);
    await vi.waitFor(() => expect(harness.runJobList).toHaveBeenCalledTimes(1));
    expect(harness.applyJobListSettlement).toHaveBeenCalledTimes(1);
  });

  it("does not allocate a request when semantic admission rejects the target", () => {
    const harness = createHarness(true);
    harness.coordinator.refresh();

    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runJobList).not.toHaveBeenCalled();
  });

  it("uses the exact supplied scope for a scoped refresh", () => {
    const harness = createHarness();
    const supplied = Object.freeze({ ...scope });
    harness.coordinator.refreshForScope(supplied);

    expect(harness.beginListRead).toHaveBeenCalledWith(
      supplied,
      refreshTarget(supplied)
    );
  });
});
