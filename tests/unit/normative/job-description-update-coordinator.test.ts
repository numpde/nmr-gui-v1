import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { requireJobDescription } from "../../../src/api/job-description";
import {
  JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type {
  JobDescriptionUpdateResult,
  SignedJobDescriptionUpdateRequest
} from "../../../src/api/job-description-update";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { RequestInputError } from "../../../src/api/request-input-error";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial,
  type Rfc9421SignedRequest
} from "../../../src/auth/rfc9421-signing";
import {
  createJobDescriptionUpdateCoordinator
} from "../../../src/features/workspace/coordinators/job-description-update-coordinator";
import {
  createJobDescriptionUpdateController,
  type JobDescriptionUpdateController,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateUnconfirmed
} from "../../../src/features/workspace/job-description-update-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import { selectJobSnapshot, type SelectedJob } from "../../../src/features/workspace/selected-job-state";
import {
  createSignedRequestPreparer,
  type SignedRequestPreparer
} from "../../../src/features/workspace/signed-request-preparation";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const ACTOR_REF = principalRef("principal:user:test-user");
const JOB_REF = requireJobRef("test Job", "job:one");
const ORIGINAL_DESCRIPTION = requireJobDescription(
  "original description",
  "Original description"
);
const UPDATED_DESCRIPTION = requireJobDescription(
  "updated description",
  "Updated description"
);
const API_CLIENT = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});
const SCOPE: JobRequestScope = Object.freeze({
  apiOrigin: API_CLIENT.origin,
  credentialRevision: 1,
  principalRef: ACTOR_REF,
  projectRef: projectRef("project:alpha"),
  jobRef: JOB_REF
});
const SNAPSHOT = Object.freeze({
  submitterRef: ACTOR_REF,
  analysisKindRef: analysisKindRef("nmr"),
  createdAt: "2026-08-03T00:00:00Z",
  description: ORIGINAL_DESCRIPTION,
  jobRef: JOB_REF,
  operationRef: requireOperationRef("operation", "operation:one"),
  projectRef: SCOPE.projectRef,
  requestFingerprint: requireSha256Fingerprint(
    "request fingerprint",
    `sha256:${"a".repeat(64)}`
  ),
  specificationFingerprint: requireSha256Fingerprint(
    "specification fingerprint",
    `sha256:${"b".repeat(64)}`
  ),
  state: "open" as const
});
const SELECTED = selectJobSnapshot(SCOPE, SNAPSHOT)!;

let credential: ImportedSigningCredential & { principalRef: typeof ACTOR_REF };

beforeAll(async () => {
  credential = {
    ...await importClientSigningJson(CLIENT_SIGNING_JSON),
    principalRef: ACTOR_REF
  };
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function signedContext(
  input: Parameters<SignedRequestPreparer["json"]>[0]
): Rfc9421SignedRequest<"PATCH", string> {
  return {
    method: "PATCH",
    url: input.url,
    headers: {
      "Content-Type": "application/json",
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    },
    body: input.body
  } as unknown as Rfc9421SignedRequest<"PATCH", string>;
}

function requestPreparer() {
  return {
    get: vi.fn(),
    put: vi.fn(),
    json: vi.fn(async (input) => signedContext(input))
  } as unknown as SignedRequestPreparer & {
    json: ReturnType<typeof vi.fn<SignedRequestPreparer["json"]>>;
  };
}

function correlationPreparer(
  change: "method" | "url" | "body" | "bodyless"
): ReturnType<typeof requestPreparer> {
  const actual = createSignedRequestPreparer({
    buildSigningMaterial: (input) => buildRfc9421SigningMaterial({
      ...input,
      ...(change === "method" ? { method: "POST" as const } : {}),
      ...(change === "url" ? { url: `${input.url}/changed` } : {}),
      ...(change === "body" ? { body: `${input.body} ` } : {}),
      ...(change === "bodyless" ? { body: undefined } : {})
    }),
    signSigningMaterial: signRfc9421SigningMaterial
  });
  const preparer = requestPreparer();
  preparer.json.mockImplementation((input) => actual.json(input));
  return preparer;
}

function successResult() {
  const job = Object.freeze({
    ...SNAPSHOT,
    description: UPDATED_DESCRIPTION
  });
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: Object.freeze({
      schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
      job
    })
  };
}

function unconfirmedState(): JobDescriptionUpdateUnconfirmed {
  return Object.freeze({
    status: "unconfirmed",
    apiOrigin: SCOPE.apiOrigin,
    actorRef: SCOPE.principalRef,
    projectRef: SCOPE.projectRef,
    jobRef: SCOPE.jobRef,
    description: UPDATED_DESCRIPTION,
    message: "Earlier outcome unknown."
  });
}

function setup(
  initial: JobDescriptionUpdateState = { status: "idle" },
  preparer = requestPreparer()
) {
  const controller = createJobDescriptionUpdateController(initial);
  const runtime = createSignedRequestRuntime(() => "2026-08-03T00:00:00Z");
  const begin = vi.fn(() => runtime.begin("job-description-update"));
  const release = vi.fn(runtime.release);
  const publishHandoff = vi.fn(runtime.publishHandoff);
  const publishSettlement = vi.fn(runtime.publishSettlement);
  const cancelCurrent = vi.fn(() => runtime.cancel("job-description-update"));
  const signedRequests = {
    cancelCurrent,
    begin,
    isCurrent: runtime.isCurrent,
    release,
    publishHandoff,
    publishSettlement
  };
  const runJobDescriptionUpdate = vi.fn<
    (request: SignedJobDescriptionUpdateRequest) => Promise<JobDescriptionUpdateResult>
  >(async () => successResult());
  const armTabLocalRecovery = vi.fn();
  const applySuccessfulSnapshot = vi.fn();
  let selectedJob: SelectedJob | undefined = SELECTED;
  let currentScope: JobRequestScope | undefined = SCOPE;
  let currentCredential: ImportedSigningCredential | null = credential;
  let credentialRevision = 1;
  let credentialImportOpen = false;
  let credentialUsable = true;
  let currentApiClient = API_CLIENT;
  let currentJobList: JobListState = { status: "idle" };
  const coordinator = createJobDescriptionUpdateCoordinator({
    controller,
    signedRequests,
    signedRequestPreparer: {
      sign: (input) => preparer.json({
        method: "PATCH",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    runJobDescriptionUpdate,
    armTabLocalRecovery,
    readSelectedJob: () => selectedJob,
    readJobList: () => currentJobList,
    readCurrentTarget: () => currentScope === undefined
      ? null
      : {
          apiOrigin: currentScope.apiOrigin,
          actorRef: currentScope.principalRef,
          projectRef: currentScope.projectRef,
          jobRef: currentScope.jobRef
        },
    readCurrentJobScope: () => currentScope,
    readCredentialAuthority: () => ({
      credential: currentCredential,
      credentialRevision,
      credentialImportOpen
    }),
    readApiClient: () => currentApiClient,
    credentialIsUsable: (candidate, origin) =>
      credentialUsable && candidate !== null && !origin.startsWith("http://"),
    applySuccessfulSnapshot
  });
  const admission = (
    rawDescription: string = UPDATED_DESCRIPTION
  ) => {
    const update = controller.read();
    if (
      update.status === "preparing" ||
      update.status === "running" ||
      update.status === "not-tracked"
    ) throw new Error("Expected a start candidate.");
    return {
      selectedJob: SELECTED,
      update,
      rawDescription,
      credential,
      credentialRevision: 1,
      apiClient: API_CLIENT,
      scope: SCOPE
    };
  };
  return {
    controller,
    coordinator,
    runtime,
    begin,
    release,
    publishHandoff,
    publishSettlement,
    cancelCurrent,
    preparer,
    runJobDescriptionUpdate,
    armTabLocalRecovery,
    applySuccessfulSnapshot,
    admission,
    save(rawDescription: string = UPDATED_DESCRIPTION) {
      const update = controller.read();
      if (
        update.status === "preparing" ||
        update.status === "running" ||
        update.status === "not-tracked"
      ) throw new Error("Expected a description-update start candidate.");
      return coordinator.save(SELECTED, update, rawDescription);
    },
    setSelectedJob(next: SelectedJob | undefined) {
      selectedJob = next;
    },
    setScope(next: JobRequestScope | undefined) {
      currentScope = next;
    },
    setCredential(
      next: ImportedSigningCredential | null,
      revision: number
    ) {
      currentCredential = next;
      credentialRevision = revision;
    },
    setCredentialImportOpen(next: boolean) {
      credentialImportOpen = next;
    },
    setCredentialUsable(next: boolean) {
      credentialUsable = next;
    },
    setApiClient(next: typeof API_CLIENT) {
      currentApiClient = next;
    },
    setJobList(next: JobListState) {
      currentJobList = next;
    }
  };
}

describe("Job-description-update coordinator", () => {
  it("constructs without effects and rejects stale update and selected candidates", async () => {
    const test = setup();
    const admission = test.admission();
    const notify = vi.fn();
    test.controller.subscribe(notify);

    await test.coordinator.save(
      admission.selectedJob,
      { ...admission.update },
      admission.rawDescription
    );
    test.setSelectedJob({ ...SELECTED });
    await test.coordinator.save(
      admission.selectedJob,
      admission.update,
      admission.rawDescription
    );

    expect(test.begin).not.toHaveBeenCalled();
    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
    expect(Object.isFrozen(test.coordinator)).toBe(true);
    expect(test.cancelCurrent).not.toHaveBeenCalled();
    expect(test.applySuccessfulSnapshot).not.toHaveBeenCalled();
  });

  it("admits and starts the exact public save command synchronously", async () => {
    const test = setup();
    const update = test.controller.read();
    if (update.status !== "idle") throw new Error("Expected idle update state.");

    test.coordinator.save(SELECTED, update, UPDATED_DESCRIPTION);

    expect(test.begin).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(test.runJobDescriptionUpdate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(test.applySuccessfulSnapshot).toHaveBeenCalledWith(
      successResult().response.job
    ));
  });

  it("does not allocate a request for detached public save candidates", () => {
    const test = setup();
    const update = test.controller.read();
    if (update.status !== "idle") throw new Error("Expected idle update state.");

    test.coordinator.save({ ...SELECTED }, update, UPDATED_DESCRIPTION);
    test.coordinator.save(SELECTED, { ...update }, UPDATED_DESCRIPTION);

    expect(test.begin).not.toHaveBeenCalled();
    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it.each([
    "missing credential",
    "credential import",
    "missing scope",
    "origin mismatch",
    "unusable credential",
    "running Job list"
  ] as const)("keeps blocked public save admission inert for %s", async (block) => {
    const test = setup();
    if (block === "missing credential") test.setCredential(null, 1);
    if (block === "credential import") test.setCredentialImportOpen(true);
    if (block === "missing scope") test.setScope(undefined);
    if (block === "origin mismatch") {
      test.setApiClient(createApiClient({
        nmrApiOrigin: "https://other-api.example.test"
      }));
    }
    if (block === "unusable credential") test.setCredentialUsable(false);
    if (block === "running Job list") {
      test.setJobList({
        status: "running",
        apiOrigin: SCOPE.apiOrigin,
        credentialRevision: SCOPE.credentialRevision,
        principalRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        response: null,
        cursorHistory: []
      });
    }

    await test.save();

    expect(test.begin).not.toHaveBeenCalled();
    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.applySuccessfulSnapshot).not.toHaveBeenCalled();
  });

  it("owns preparation cancellation and exact recovery commands", () => {
    const preparation = setup();
    const update = preparation.controller.read();
    if (update.status !== "idle") throw new Error("Expected idle update state.");
    const preparing = preparation.controller.beginPreparation(update, {
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: SCOPE.jobRef,
      description: UPDATED_DESCRIPTION
    });
    if (preparing === undefined) throw new Error("Expected preparation.");
    const request = preparation.runtime.begin("job-description-update");
    let requestWasCanceledBeforeSettlement = false;
    preparation.controller.subscribe(() => {
      const state = preparation.controller.read();
      if (state.status === "idle") {
        requestWasCanceledBeforeSettlement = request.lease.signal.aborted;
      }
    });

    preparation.coordinator.cancelPreparation(preparing);

    expect(request.lease.signal.aborted).toBe(true);
    expect(requestWasCanceledBeforeSettlement).toBe(true);
    expect(preparation.controller.read()).toEqual({ status: "idle" });

    const recovery = setup(unconfirmedState());
    const unconfirmed = recovery.controller.read();
    if (unconfirmed.status !== "unconfirmed") {
      throw new Error("Expected unconfirmed recovery.");
    }
    recovery.coordinator.pauseRecovery(unconfirmed);
    const paused = recovery.controller.read();
    if (paused.status !== "not-tracked") throw new Error("Expected paused recovery.");
    recovery.coordinator.resumeRecovery(paused);
    expect(recovery.controller.read().status).toBe("unconfirmed");

    const discarded = setup(unconfirmedState());
    const discardUnconfirmed = discarded.controller.read();
    if (discardUnconfirmed.status !== "unconfirmed") {
      throw new Error("Expected unconfirmed recovery.");
    }
    const discardCandidate = discarded.controller.stopTracking(
      discardUnconfirmed
    );
    if (discardCandidate === undefined) throw new Error("Expected paused recovery.");
    discarded.coordinator.discardRecovery(discardCandidate);
    expect(discarded.controller.read()).toEqual({ status: "idle" });
  });

  it("leaves stale preparation and recovery candidates inert", () => {
    const preparation = setup();
    const idle = preparation.controller.read();
    if (idle.status !== "idle") throw new Error("Expected idle update state.");
    const preparing = preparation.controller.beginPreparation(idle, {
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: SCOPE.jobRef,
      description: UPDATED_DESCRIPTION
    });
    if (preparing === undefined) throw new Error("Expected preparation.");

    preparation.coordinator.cancelPreparation({ ...preparing });

    expect(preparation.cancelCurrent).not.toHaveBeenCalled();
    expect(preparation.controller.read()).toBe(preparing);

    const recovery = setup(unconfirmedState());
    const unconfirmed = recovery.controller.read();
    if (unconfirmed.status !== "unconfirmed") {
      throw new Error("Expected unconfirmed recovery.");
    }
    recovery.coordinator.pauseRecovery({ ...unconfirmed });
    expect(recovery.controller.read()).toBe(unconfirmed);
  });

  it("records invalid initial input without allocating a request or evidence", async () => {
    const test = setup();

    await test.save("");

    expect(test.controller.read()).toMatchObject({
      status: "invalid",
      jobRef: JOB_REF,
      attemptedDescription: "",
      message: expect.stringContaining("Job description is invalid")
    });
    expect(test.begin).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
  });

  it.each(["saved", "observed", "invalid"] as const)(
    "clears exact %s feedback for an unchanged description",
    async (status) => {
      const initial: JobDescriptionUpdateState = status === "saved"
        ? { status, jobRef: JOB_REF, description: ORIGINAL_DESCRIPTION }
        : status === "observed"
          ? { status, jobRef: JOB_REF, message: "Observed." }
          : {
              status,
              jobRef: JOB_REF,
              attemptedDescription: "bad",
              message: "Invalid."
            };
      const test = setup(initial);

      await test.save(ORIGINAL_DESCRIPTION);

      expect(test.controller.read()).toEqual({ status: "idle" });
      expect(test.begin).not.toHaveBeenCalled();
    }
  );

  it("leaves idle unchanged and does not clear matching unconfirmed recovery", async () => {
    const idle = setup();
    const notify = vi.fn();
    idle.controller.subscribe(notify);
    await idle.save(ORIGINAL_DESCRIPTION);
    expect(notify).not.toHaveBeenCalled();
    expect(idle.begin).not.toHaveBeenCalled();

    const recovery = unconfirmedState();
    const retry = setup(recovery);
    await retry.save(UPDATED_DESCRIPTION);
    expect(retry.runJobDescriptionUpdate).toHaveBeenCalledOnce();
    expect(retry.applySuccessfulSnapshot).toHaveBeenCalledOnce();
  });

  it.each(["target", "value", "structural-copy"] as const)(
    "preserves unconfirmed recovery for a %s retry mismatch",
    async (mismatch) => {
      const recovery = unconfirmedState();
      const test = setup(recovery);
      let admission = test.admission(
        mismatch === "value" ? "" : UPDATED_DESCRIPTION
      );
      if (mismatch === "target") {
        test.setScope({
          ...SCOPE,
          jobRef: requireJobRef("other Job", "job:other")
        });
      } else if (mismatch === "structural-copy") {
        admission = { ...admission, update: { ...admission.update } };
      }

      await test.coordinator.save(
        admission.selectedJob,
        admission.update,
        admission.rawDescription
      );

      expect(test.controller.read()).toMatchObject({
        status: "unconfirmed",
        description: UPDATED_DESCRIPTION,
        ...(mismatch === "value"
          ? { message: expect.stringContaining("Retry that exact value") }
          : { message: recovery.message })
      });
      expect(test.begin).not.toHaveBeenCalled();
      expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
    }
  );

  it("admits exact initial and retry preparation before request allocation", async () => {
    for (const initial of [{ status: "idle" } as const, unconfirmedState()]) {
      const order: string[] = [];
      const controller = createJobDescriptionUpdateController(initial);
      const beginPreparation = controller.beginPreparation;
      let admittedPreparation: ReturnType<
        JobDescriptionUpdateController["beginPreparation"]
      >;
      const orderedController = {
        ...controller,
        beginPreparation(candidate, attempt) {
          order.push("preparation");
          admittedPreparation = beginPreparation(candidate, attempt);
          return admittedPreparation;
        }
      } satisfies JobDescriptionUpdateController;
      const test = setup(initial);
      const runtimeBegin = test.begin;
      runtimeBegin.mockImplementation(() => {
        order.push("request");
        return test.runtime.begin("job-description-update");
      });
      const custom = createJobDescriptionUpdateCoordinator({
        controller: orderedController,
        signedRequests: {
          cancelCurrent: test.cancelCurrent,
          begin: test.begin,
          isCurrent: test.runtime.isCurrent,
          release: test.release,
          publishHandoff: test.publishHandoff,
          publishSettlement: test.publishSettlement
        },
        signedRequestPreparer: {
          sign: (input) => test.preparer.json({
            method: "PATCH",
            credential: input.credential,
            url: input.url,
            body: input.body,
            expectedApiOrigin: input.expectedApiOrigin
          })
        },
        runJobDescriptionUpdate: test.runJobDescriptionUpdate,
        armTabLocalRecovery: test.armTabLocalRecovery,
        readSelectedJob: () => SELECTED,
        readJobList: () => ({ status: "idle" }),
        readCurrentTarget: () => ({
          apiOrigin: SCOPE.apiOrigin,
          actorRef: SCOPE.principalRef,
          projectRef: SCOPE.projectRef,
          jobRef: SCOPE.jobRef
        }),
        readCurrentJobScope: () => SCOPE,
        readCredentialAuthority: () => ({
          credential,
          credentialRevision: 1,
          credentialImportOpen: false
        }),
        readApiClient: () => API_CLIENT,
        credentialIsUsable: () => true,
        applySuccessfulSnapshot: test.applySuccessfulSnapshot
      });
      const update = orderedController.read();
      if (update.status === "preparing" || update.status === "running" || update.status === "not-tracked") throw new Error("Expected start.");
      await custom.save(SELECTED, update, UPDATED_DESCRIPTION);
      expect(order.slice(0, 2)).toEqual(["preparation", "request"]);
      const input = test.preparer.json.mock.calls[0]![0];
      expect(input.method).toBe("PATCH");
      expect(input.url).toBe("https://api.example.test/v1/jobs/job:one");
      expect(input.body).toBe('{"description":"Updated description"}');
      expect(admittedPreparation).toMatchObject({
        description: UPDATED_DESCRIPTION,
        ...(initial.status === "unconfirmed"
          ? { retryAnchorMessage: initial.message }
          : {})
      });
    }
  });

  it.each(["method", "url", "body", "bodyless"] as const)(
    "rejects signed-request %s drift before handoff",
    async (change) => {
      const test = setup({ status: "idle" }, correlationPreparer(change));
      await test.save();
      expect(test.controller.read()).toMatchObject({ status: "invalid" });
      expect(test.publishHandoff).not.toHaveBeenCalled();
      expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
      expect(test.release).toHaveBeenCalledOnce();
    }
  );

  it.each(["approved", "generic"] as const)(
    "records %s signing failure before handoff and preserves retry recovery",
    async (kind) => {
      for (const initial of [{ status: "idle" } as const, unconfirmedState()]) {
        const test = setup(initial);
        test.preparer.json.mockRejectedValue(
          kind === "approved"
            ? new RequestInputError({
                code: "job-description-update-body-too-large"
              })
            : new Error("private signing detail")
        );
        await test.save();
        expect(test.controller.read().status).toBe(
          initial.status === "unconfirmed" ? "unconfirmed" : "invalid"
        );
        expect(JSON.stringify(test.controller.read())).not.toContain("private");
        if (kind === "approved") {
          expect(JSON.stringify(test.controller.read())).toContain(
            "exceeds the API contract body budget"
          );
        }
        expect(test.publishHandoff).not.toHaveBeenCalled();
        expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
        expect(test.runtime.readHistory()).toEqual([]);
        expect(test.release).toHaveBeenCalledOnce();
      }
    }
  );

  it.each([
    "credential-object",
    "credential-revision",
    "credential-import",
    "credential-unusable",
    "actor",
    "api-origin",
    "project",
    "job"
  ] as const)("rejects changed %s authority before handoff", async (change) => {
    const test = setup();
    const signing = deferred<Rfc9421SignedRequest<"PATCH", string>>();
    test.preparer.json.mockImplementation(() => signing.promise);
    const operation = test.save();
    await vi.waitFor(() => expect(test.preparer.json).toHaveBeenCalledOnce());
    const input = test.preparer.json.mock.calls[0]![0];
    if (change === "credential-object") {
      test.setCredential({ ...credential }, 1);
    } else if (change === "credential-revision") {
      test.setCredential(credential, 2);
    } else if (change === "credential-import") {
      test.setCredentialImportOpen(true);
    } else if (change === "credential-unusable") {
      test.setCredentialUsable(false);
    } else if (change === "actor") {
      test.setCredential({
        ...credential,
        principalRef: requirePrincipalRef("other actor", "principal:user:other")
      }, 1);
    } else if (change === "api-origin") {
      test.setApiClient(createApiClient({
        nmrApiOrigin: "https://next-api.example.test"
      }));
    } else if (change === "project") {
      test.setScope({ ...SCOPE, projectRef: projectRef("project:other") });
    } else {
      test.setScope({
        ...SCOPE,
        jobRef: requireJobRef("other Job", "job:other")
      });
    }
    signing.resolve(signedContext(input));
    await operation;
    expect(test.runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(test.controller.read()).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("changed before")
    });
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("does not require the selected snapshot object to remain unchanged after signing", async () => {
    const test = setup();
    const signing = deferred<Rfc9421SignedRequest<"PATCH", string>>();
    test.preparer.json.mockImplementation(() => signing.promise);
    const operation = test.save();
    await vi.waitFor(() => expect(test.preparer.json).toHaveBeenCalledOnce());
    test.setSelectedJob({ ...SELECTED, snapshot: { ...SNAPSHOT } });
    signing.resolve(signedContext(test.preparer.json.mock.calls[0]![0]));
    await operation;
    expect(test.runJobDescriptionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ expectedJob: SNAPSHOT })
    );
  });

  it("orders semantic handoff, evidence, recovery arm, and runner entry", async () => {
    const order: string[] = [];
    const controller = createJobDescriptionUpdateController();
    const recordHandoff = controller.recordHandoff;
    const orderedController = {
      ...controller,
      recordHandoff(candidate) {
        order.push("semantic");
        return recordHandoff(candidate);
      }
    } satisfies JobDescriptionUpdateController;
    const test = setup();
    test.publishHandoff.mockImplementation((snapshot, request) => {
      order.push("evidence");
      return test.runtime.publishHandoff(snapshot, request);
    });
    test.armTabLocalRecovery.mockImplementation(() => order.push("arm"));
    test.runJobDescriptionUpdate.mockImplementation(async (request) => {
      order.push("runner");
      expect(orderedController.read().status).toBe("running");
      expect(test.runtime.readHistory()).toHaveLength(1);
      expect(request.expectedJob).toBe(SNAPSHOT);
      return successResult();
    });
    const coordinator = createJobDescriptionUpdateCoordinator({
      controller: orderedController,
      signedRequests: {
        cancelCurrent: test.cancelCurrent,
        begin: test.begin,
        isCurrent: test.runtime.isCurrent,
        release: test.release,
        publishHandoff: test.publishHandoff,
        publishSettlement: test.publishSettlement
      },
      signedRequestPreparer: {
        sign: (input) => test.preparer.json({
          method: "PATCH",
          credential: input.credential,
          url: input.url,
          body: input.body,
          expectedApiOrigin: input.expectedApiOrigin
        })
      },
      runJobDescriptionUpdate: test.runJobDescriptionUpdate,
      armTabLocalRecovery: test.armTabLocalRecovery,
      readSelectedJob: () => SELECTED,
      readJobList: () => ({ status: "idle" }),
      readCurrentTarget: () => ({
        apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        jobRef: SCOPE.jobRef
      }),
      readCurrentJobScope: () => SCOPE,
      readCredentialAuthority: () => ({
        credential,
        credentialRevision: 1,
        credentialImportOpen: false
      }),
      readApiClient: () => API_CLIENT,
      credentialIsUsable: () => true,
      applySuccessfulSnapshot: test.applySuccessfulSnapshot
    });
    const update = orderedController.read();
    if (update.status !== "idle") throw new Error("Expected idle.");
    await coordinator.save(SELECTED, update, UPDATED_DESCRIPTION);
    expect(order).toEqual(["semantic", "evidence", "arm", "runner"]);
  });

  it("does not run when semantic or evidence handoff is rejected", async () => {
    const semanticController = {
      ...createJobDescriptionUpdateController(),
      recordHandoff: vi.fn(() => undefined)
    } satisfies JobDescriptionUpdateController;
    const semanticTest = setup();
    const semantic = createJobDescriptionUpdateCoordinator({
      controller: semanticController,
      signedRequests: {
        cancelCurrent: semanticTest.cancelCurrent,
        begin: semanticTest.begin,
        isCurrent: semanticTest.runtime.isCurrent,
        release: semanticTest.release,
        publishHandoff: semanticTest.publishHandoff,
        publishSettlement: semanticTest.publishSettlement
      },
      signedRequestPreparer: {
        sign: (input) => semanticTest.preparer.json({
          method: "PATCH",
          credential: input.credential,
          url: input.url,
          body: input.body,
          expectedApiOrigin: input.expectedApiOrigin
        })
      },
      runJobDescriptionUpdate: semanticTest.runJobDescriptionUpdate,
      armTabLocalRecovery: semanticTest.armTabLocalRecovery,
      readSelectedJob: () => SELECTED,
      readJobList: () => ({ status: "idle" }),
      readCurrentTarget: () => null,
      readCurrentJobScope: () => SCOPE,
      readCredentialAuthority: () => ({ credential, credentialRevision: 1, credentialImportOpen: false }),
      readApiClient: () => API_CLIENT,
      credentialIsUsable: () => true,
      applySuccessfulSnapshot: semanticTest.applySuccessfulSnapshot
    });
    const update = semanticController.read();
    if (update.status !== "idle") throw new Error("Expected idle.");
    await expect(
      semantic.save(SELECTED, update, UPDATED_DESCRIPTION)
    ).rejects.toThrow("Description handoff lost its active preparation.");
    expect(semanticTest.runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(semanticTest.release).toHaveBeenCalledOnce();

    const evidence = setup();
    evidence.publishHandoff.mockImplementation((snapshot, request) => {
      evidence.runtime.cancel("job-description-update");
      evidence.controller.resetForContext("origin-change");
      return evidence.runtime.publishHandoff(snapshot, request);
    });
    await evidence.save();
    expect(evidence.armTabLocalRecovery).not.toHaveBeenCalled();
    expect(evidence.runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(evidence.controller.read().status).toBe("unconfirmed");
  });

  it.each([
    ["rejection", {
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Conflict" },
      problemSource: "problem-json"
    } satisfies JobDescriptionUpdateResult, "invalid"],
    ["timeout", {
      status: "unconfirmed",
      cause: "timeout",
      message: "Timed out."
    } satisfies JobDescriptionUpdateResult, "unconfirmed"],
    ["network", {
      status: "unconfirmed",
      cause: "network-error",
      message: "Network failed."
    } satisfies JobDescriptionUpdateResult, "unconfirmed"],
    ["problem", {
      status: "unconfirmed",
      cause: "problem",
      httpStatus: 503,
      problem: { status: 503, title: "Unavailable" },
      problemSource: "problem-json",
      message: "Unknown response."
    } satisfies JobDescriptionUpdateResult, "unconfirmed"],
    ["malformed", {
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 200,
      message: "Malformed success."
    } satisfies JobDescriptionUpdateResult, "unconfirmed"],
    ["oversized", {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: 200,
      message: "Oversized response."
    } satisfies JobDescriptionUpdateResult, "unconfirmed"]
  ] as const)("settles returned %s without applying a snapshot", async (
    _case,
    result,
    status
  ) => {
    const test = setup();
    test.runJobDescriptionUpdate.mockResolvedValue(result);
    await test.save();
    expect(test.controller.read().status).toBe(status);
    expect(test.applySuccessfulSnapshot).not.toHaveBeenCalled();
    expect(test.publishSettlement).toHaveBeenCalledOnce();
    expect(test.publishSettlement.mock.calls[0]![1]).toBe(
      test.publishHandoff.mock.calls[0]![1]
    );
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("applies the exact verified snapshot only after fully published success", async () => {
    const test = setup();
    const result = successResult();
    const order: string[] = [];
    test.runJobDescriptionUpdate.mockResolvedValue(result);
    test.publishSettlement.mockImplementation((snapshot, request) => {
      order.push("developer-settlement");
      expect(test.controller.read().status).toBe("saved");
      return test.runtime.publishSettlement(snapshot, request);
    });
    test.applySuccessfulSnapshot.mockImplementation(() => {
      order.push("snapshot");
      expect(test.controller.read().status).toBe("saved");
      expect(test.runtime.readHistory()[0]?.snapshot.outcome).toBeDefined();
    });
    await test.save();
    expect(test.controller.read()).toMatchObject({
      status: "saved",
      description: UPDATED_DESCRIPTION
    });
    expect(test.applySuccessfulSnapshot).toHaveBeenCalledOnce();
    expect(test.applySuccessfulSnapshot.mock.calls[0]?.[0]).toBe(
      result.response.job
    );
    expect(order).toEqual(["developer-settlement", "snapshot"]);

    const rejectedEvidence = setup();
    rejectedEvidence.publishSettlement.mockImplementation((snapshot, request) => {
      rejectedEvidence.runtime.cancel("job-description-update");
      rejectedEvidence.controller.resetForContext("origin-change");
      return rejectedEvidence.runtime.publishSettlement(snapshot, request);
    });
    await rejectedEvidence.save();
    expect(rejectedEvidence.controller.read().status).toBe("idle");
    expect(rejectedEvidence.applySuccessfulSnapshot).not.toHaveBeenCalled();
  });

  it("does not apply a snapshot when exact semantic settlement is rejected", async () => {
    const base = createJobDescriptionUpdateController();
    const controller = {
      ...base,
      recordResult: vi.fn(() => undefined)
    } satisfies JobDescriptionUpdateController;
    const test = setup();
    const coordinator = createJobDescriptionUpdateCoordinator({
      controller,
      signedRequests: {
        cancelCurrent: test.cancelCurrent,
        begin: test.begin,
        isCurrent: test.runtime.isCurrent,
        release: test.release,
        publishHandoff: test.publishHandoff,
        publishSettlement: test.publishSettlement
      },
      signedRequestPreparer: {
        sign: (input) => test.preparer.json({
          method: "PATCH",
          credential: input.credential,
          url: input.url,
          body: input.body,
          expectedApiOrigin: input.expectedApiOrigin
        })
      },
      runJobDescriptionUpdate: test.runJobDescriptionUpdate,
      armTabLocalRecovery: test.armTabLocalRecovery,
      readSelectedJob: () => SELECTED,
      readJobList: () => ({ status: "idle" }),
      readCurrentTarget: () => null,
      readCurrentJobScope: () => SCOPE,
      readCredentialAuthority: () => ({
        credential,
        credentialRevision: 1,
        credentialImportOpen: false
      }),
      readApiClient: () => API_CLIENT,
      credentialIsUsable: () => true,
      applySuccessfulSnapshot: test.applySuccessfulSnapshot
    });
    const update = controller.read();
    if (update.status !== "idle") throw new Error("Expected idle.");
    await expect(
      coordinator.save(SELECTED, update, UPDATED_DESCRIPTION)
    ).rejects.toThrow("Description settlement lost its active request.");
    expect(test.publishSettlement).not.toHaveBeenCalled();
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("preserves thrown-runner uncertainty without retaining its error", async () => {
    const test = setup();
    test.runJobDescriptionUpdate.mockRejectedValue(
      new Error("private transport implementation detail")
    );
    await test.save();
    expect(test.applySuccessfulSnapshot).not.toHaveBeenCalled();
    expect(test.controller.read()).toMatchObject({
      status: "unconfirmed",
      message: expect.stringContaining("no outcome was received")
    });
    expect(JSON.stringify(test.controller.read())).not.toContain("private");
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "port-failure"
    });
  });

  it("preserves prior uncertainty for retry rejection and port failure", async () => {
    for (const failure of ["rejection", "throw"] as const) {
      const recovery = unconfirmedState();
      const test = setup(recovery);
      if (failure === "throw") {
        test.runJobDescriptionUpdate.mockRejectedValue(new Error("private"));
      } else {
        test.runJobDescriptionUpdate.mockResolvedValue({
          status: "rejected",
          httpStatus: 409,
          problem: { status: 409, title: "Conflict" },
          problemSource: "problem-json"
        });
      }
      await test.save();
      expect(test.controller.read()).toMatchObject({
        status: "unconfirmed",
        apiOrigin: recovery.apiOrigin,
        actorRef: recovery.actorRef,
        projectRef: recovery.projectRef,
        jobRef: recovery.jobRef,
        description: recovery.description
      });
    }
  });

  it("suppresses canceled signing and late runner completion", async () => {
    const signingTest = setup();
    const signing = deferred<Rfc9421SignedRequest<"PATCH", string>>();
    signingTest.preparer.json.mockImplementation(() => signing.promise);
    const signingOperation = signingTest.save();
    await vi.waitFor(() => expect(signingTest.preparer.json).toHaveBeenCalledOnce());
    const signingInput = signingTest.preparer.json.mock.calls[0]![0];
    signingTest.runtime.cancel("job-description-update");
    const preparing = signingTest.controller.read();
    if (preparing.status !== "preparing") {
      throw new Error("Expected active preparation.");
    }
    signingTest.controller.cancelPreparation(preparing);
    signing.resolve(signedContext(signingInput));
    await signingOperation;
    expect(signingTest.publishHandoff).not.toHaveBeenCalled();
    expect(signingTest.controller.read().status).toBe("idle");

    const runnerTest = setup();
    const pending = deferred<JobDescriptionUpdateResult>();
    runnerTest.runJobDescriptionUpdate.mockImplementation(() => pending.promise);
    const runnerOperation = runnerTest.save();
    await vi.waitFor(() => expect(runnerTest.runJobDescriptionUpdate).toHaveBeenCalledOnce());
    runnerTest.runtime.cancel("job-description-update");
    runnerTest.controller.resetForContext("origin-change");
    pending.resolve(successResult());
    await runnerOperation;
    expect(runnerTest.controller.read().status).toBe("unconfirmed");
    expect(runnerTest.publishSettlement).not.toHaveBeenCalled();
    expect(runnerTest.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "stopped-waiting"
    });
  });

  it("does not overwrite settled evidence when cancellation follows settlement", async () => {
    const test = setup();
    await test.save();
    const settled = test.runtime.readHistory()[0]!.snapshot;
    test.runtime.cancel("job-description-update");
    expect(test.runtime.readHistory()[0]!.snapshot).toBe(settled);
    expect(settled.outcome).not.toMatchObject({ cause: "stopped-waiting" });
  });

  it("releases every request once and stale release cannot clear a newer request", async () => {
    const test = setup();
    const pending = deferred<JobDescriptionUpdateResult>();
    test.runJobDescriptionUpdate.mockImplementation(() => pending.promise);
    const operation = test.save();
    await vi.waitFor(() => expect(test.runJobDescriptionUpdate).toHaveBeenCalledOnce());
    test.runtime.cancel("job-description-update");
    const newer = test.runtime.begin("job-description-update");
    pending.resolve(successResult());
    await operation;
    expect(test.release).toHaveBeenCalledOnce();
    expect(test.runtime.isCurrent(newer)).toBe(true);
    expect(newer.lease.signal.aborted).toBe(false);
  });
});
