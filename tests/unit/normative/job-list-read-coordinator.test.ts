import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import { requireJobDescription } from "../../../src/api/job-description";
import type { JobListResult } from "../../../src/api/job-list";
import { requireJobRef } from "../../../src/api/job-ref";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import {
  createJobListReadCoordinator,
  type JobListReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/job-list-read-coordinator";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { createJobDirectoryController } from "../../../src/features/workspace/job-directory-controller";
import type { JobDescriptionUpdateState } from "../../../src/features/workspace/job-description-update-state";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import type { ProjectSelectionTarget } from "../../../src/features/workspace/project-discovery-state";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { testJobListCursor } from "../helpers/list-cursor-token";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain, jobListEffect } from "../../../src/features/workspace/automatic-effect-chain";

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

function createHarness(options: Readonly<{
  rejectSemanticAdmission?: boolean;
  initialList?: JobListState;
  descriptionUpdate?: JobDescriptionUpdateState;
  onSettlement?: () => void;
}> = {}) {
  let selection = {} as ProjectSelectionTarget;
  const controller = createJobDirectoryController({
    list: options.initialList ?? { status: "idle" },
    createdJobs: [],
    selected: undefined,
    detailRead: { status: "idle" }
  });
  const runtime = createSignedRequestRuntime();
  const order: string[] = [];
  const beginListRead = vi.fn((
    currentScope: Parameters<typeof controller.beginListRead>[0],
    target: Parameters<typeof controller.beginListRead>[1]
  ) => {
    order.push("semantic");
    if (options.rejectSemanticAdmission === true) return undefined;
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
      completeListRead: (...args: Parameters<typeof controller.completeListRead>) => {
        const result = controller.completeListRead(...args);
        if (options.onSettlement) { selection = {} as ProjectSelectionTarget; options.onSettlement(); }
        return result;
      }
    },
    requests: { begin, executeRead },
    signedRequestPreparer: { sign },
    runJobList,
    readJobList: () => controller.read().list,
    readJobDescriptionUpdate: () =>
      options.descriptionUpdate ?? { status: "idle" as const },
    readCurrentProjectScope: () => scope,
    readProjectSelection: () => selection,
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
  it("rejects a foreign Project page before signing its continuation", async () => {
    const jobs = [jobSnapshot({ projectRef: scope.projectRef })];
    const h = createHarness({ initialList: {
      ...scope, ...result(), response: { ...result().response, jobs }, cursorHistory: []
    } });
    h.runJobList.mockResolvedValueOnce({
      ...result(), response: {
        ...result().response, projectRef: projectRef("project:other"), nextCursor: testJobListCursor("page-two")
      }
    });

    h.coordinator.refresh();
    await vi.waitFor(() => expect(h.applyJobListSettlement).toHaveBeenCalledOnce());
    expect(h.sign).toHaveBeenCalledOnce();
    expect(h.controller.read().list).toMatchObject({ status: "malformed-success", response: { jobs } });
  });

  it("drops old settlement consequences when the Project selection changes during publication", async () => {
    const settled = vi.fn();
    const harness = createHarness({ onSettlement: settled });
    harness.coordinator.refresh();
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
    expect(harness.applyJobListSettlement).not.toHaveBeenCalled();
  });

  it("blocks an automatic list feedback before admission but allows a fresh manual refresh", async () => {
    const harness = createHarness();
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope, readScope: () => scope, now: () => 0, reportBlocked: blocked });
    chain.dispatch(jobListEffect(scope.projectRef), child => harness.coordinator.refreshAutomatic(child));
    expect(harness.beginListRead).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
    harness.coordinator.refresh();
    await vi.waitFor(() => expect(harness.runJobList).toHaveBeenCalledOnce());
  });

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
    const harness = createHarness({ rejectSemanticAdmission: true });
    harness.coordinator.refresh();

    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runJobList).not.toHaveBeenCalled();
  });

  it("does not allocate a continuation while a description update is active", () => {
    const harness = createHarness({
      initialList: {
        status: "success",
        ...scope,
        httpStatus: 200,
        response: {
          ...result().response,
          nextCursor: testJobListCursor("page-two")
        },
        cursorHistory: []
      },
      descriptionUpdate: {
        status: "preparing",
        apiOrigin: scope.apiOrigin,
        actorRef: scope.principalRef,
        projectRef: scope.projectRef,
        jobRef: requireJobRef("description update Job", "job:first"),
        description: requireJobDescription(
          "description update",
          "Updated description"
        )
      }
    });

    harness.coordinator.continue();

    expect(harness.beginListRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
  });

});
