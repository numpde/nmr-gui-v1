import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { applyWorkspaceUpdateEvent, type WorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-state-update";
import type { JobStateUpdateResult } from "../../../src/api/job-state-update";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  createJobStateUpdateCoordinator
} from "../../../src/features/workspace/coordinators/job-state-update-coordinator";
import {
  createJobStateUpdateController
} from "../../../src/features/workspace/job-state-update-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const PRINCIPAL = principalRef("principal:operator");
const STARTING_JOB = jobSnapshot({
  submitterRef: PRINCIPAL,
  projectRef: projectRef("project:alpha"),
  state: "open"
});
const SCOPE = Object.freeze({
  apiOrigin: API_ORIGIN,
  credentialRevision: 1,
  principalRef: PRINCIPAL,
  projectRef: STARTING_JOB.projectRef,
  jobRef: STARTING_JOB.jobRef
}) satisfies JobRequestScope;
const SELECTED = selectJobSnapshot(SCOPE, STARTING_JOB)!;

let credential: ImportedSigningCredential;

beforeAll(async () => {
  credential = {
    ...await importClientSigningJson(CLIENT_SIGNING_JSON),
    principalRef: PRINCIPAL
  };
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function signedPut(
  url: string,
  body: string
): Rfc9421SignedRequest<"PUT", string> {
  return {
    method: "PUT",
    url,
    headers: {
      "Content-Type": "application/json",
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    },
    body
  } as unknown as Rfc9421SignedRequest<"PUT", string>;
}

function committedResult(): Extract<
  JobStateUpdateResult,
  { status: "committed" }
> {
  return {
    status: "committed",
    httpStatus: 200,
    response: {
      schemaId: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
      job: Object.freeze({ ...STARTING_JOB, state: "closed" })
    }
  };
}

function setup(selected = SELECTED) {
  const events: string[] = [];
  const controller = createJobStateUpdateController();
  const requests = createSignedRequestRuntime();
  const result = deferred<JobStateUpdateResult>();
  const begin = vi.fn(() => {
    events.push("allocate");
    return requests.begin("job-state-update");
  });
  const runJobStateUpdate = vi.fn(() => result.promise);
  const applyCommittedSnapshot = vi.fn(() => events.push("consequence"));
  const release = vi.fn(requests.release);
  const watchAttempts = vi.fn();
  const onUpdateEvent = vi.fn((event: WorkspaceUpdateEvent) => applyWorkspaceUpdateEvent(event, workspaceUpdatePorts({
    readProjectScope: () => SCOPE, readSelectedJobTarget: () => selected.target,
    resources: { attempts: { startWatch: watchAttempts }, results: { startWatch: vi.fn() } },
    jobDirectory: { ...workspaceUpdatePorts().jobDirectory, applyVerifiedJobSnapshot: applyCommittedSnapshot }
  })));
  const reportCommitted = vi.fn();
  const reportDefinitiveFailure = vi.fn();
  const coordinator = createJobStateUpdateCoordinator({
    controller: {
      read: controller.read,
      begin: (...input) => {
        events.push("admit");
        return controller.begin(...input);
      },
      handOff: controller.handOff,
      failPreparation: controller.failPreparation,
      settle: (...input) => {
        events.push("settle");
        return controller.settle(...input);
      },
      cancelPreparation: controller.cancelPreparation,
      stopWaiting: controller.stopWaiting,
      discard: controller.discard
    },
    signedRequests: {
      begin,
      cancelCurrent: () => requests.cancel("job-state-update"),
      isCurrent: requests.isCurrent,
      release,
      publishHandoff: requests.publishHandoff,
      publishSettlement: (snapshot, request) => {
        events.push("evidence");
        return requests.publishSettlement(snapshot, request);
      }
    },
    signedRequestPreparer: {
      sign: vi.fn(async (input) => signedPut(input.url, input.body))
    },
    runJobStateUpdate,
    readSelectedJob: () => selected,
    readCurrentJobScope: () => SCOPE,
    readCredentialAuthority: () => ({
      credential,
      credentialRevision: SCOPE.credentialRevision
    }),
    readApiClient: () => createApiClient({ nmrApiOrigin: API_ORIGIN }),
    credentialIsUsable: () => true,
    armTabLocalRecovery: vi.fn(),
    onUpdateEvent,
    reportCommitted,
    reportDefinitiveFailure
  });
  return {
    events,
    controller,
    requests,
    result,
    begin,
    runJobStateUpdate,
    applyCommittedSnapshot,
    onUpdateEvent,
    watchAttempts,
    reportCommitted,
    reportDefinitiveFailure,
    release,
    coordinator
  };
}

describe("Job-state update coordinator", () => {
  it("reports only confirmed activation with the original selected target", async () => {
    const selected = selectJobSnapshot(SCOPE, { ...STARTING_JOB, state: "closed" })!;
    const test = setup(selected);
    test.coordinator.updateExact(selected);
    await vi.waitFor(() => expect(test.runJobStateUpdate).toHaveBeenCalledOnce());
    test.result.resolve({ ...committedResult(), response: {
      ...committedResult().response, job: { ...STARTING_JOB, state: "open" }
    } });
    await vi.waitFor(() => expect(test.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "job-state-committed", scope: SCOPE, snapshot: expect.objectContaining({ state: "open" }), target: selected.target }));
    expect(test.applyCommittedSnapshot).toHaveBeenCalledOnce();
  });

  it("admits the exact selected Job before allocating its request", async () => {
    const test = setup();

    test.coordinator.updateExact({ ...SELECTED });
    expect(test.begin).not.toHaveBeenCalled();

    test.coordinator.updateExact(SELECTED);
    expect(test.events.slice(0, 2)).toEqual(["admit", "allocate"]);
    await vi.waitFor(() => expect(test.runJobStateUpdate).toHaveBeenCalledOnce());

    test.result.resolve(committedResult());
    await vi.waitFor(() => expect(test.applyCommittedSnapshot).toHaveBeenCalledOnce());
    expect(test.applyCommittedSnapshot).toHaveBeenCalledWith(
      SCOPE,
      committedResult().response.job
    );
    expect(test.controller.read()).toEqual({ status: "idle" });
    expect(test.watchAttempts).not.toHaveBeenCalled();
    expect(test.onUpdateEvent).toHaveBeenCalledOnce();
    expect(test.reportCommitted).toHaveBeenCalledOnce();
    expect(test.reportDefinitiveFailure).not.toHaveBeenCalled();
    expect(test.events).toEqual([
      "admit",
      "allocate",
      "settle",
      "evidence",
      "consequence"
    ]);
  });

  it("does not apply a late committed snapshot after request ownership is lost", async () => {
    const test = setup();
    test.coordinator.updateExact(SELECTED);
    await vi.waitFor(() => expect(test.runJobStateUpdate).toHaveBeenCalledOnce());

    test.requests.cancel("job-state-update");
    test.result.resolve(committedResult());
    await vi.waitFor(() => expect(test.release).toHaveBeenCalledOnce());

    expect(test.controller.read().status).toBe("running");
    expect(test.applyCommittedSnapshot).not.toHaveBeenCalled();
    expect(test.onUpdateEvent).not.toHaveBeenCalled();
    expect(test.reportCommitted).not.toHaveBeenCalled();
    expect(test.reportDefinitiveFailure).not.toHaveBeenCalled();
    expect(test.events).not.toContain("settle");
  });
});
