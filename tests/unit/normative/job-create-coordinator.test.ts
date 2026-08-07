import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type {
  JobCreateResult,
  SignedJobCreateRequest
} from "../../../src/api/job-create";
import type { JobReadResult } from "../../../src/api/job-read";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import {
  createJobCreateCoordinator,
  type AdmittedInitialJobCreate
} from "../../../src/features/workspace/coordinators/job-create-coordinator";
import {
  createJobCreateController,
  type JobCreateController,
  type JobCreateRetryCandidate
} from "../../../src/features/workspace/job-create-controller";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { prepareJobCreateAttempt } from "../../../src/features/workspace/job-create-request-preparation";
import {
  createJobCreateWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import type {
  SignedRequestPreparer
} from "../../../src/features/workspace/signed-request-preparation";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import {
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";

const ACTOR_REF = requirePrincipalRef("test actor", "principal:user:test-user");
const API_CLIENT = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});
const DRAFT = {
  identity: {
    jobRef: requireJobRef("test Job", "job:one"),
    operationRef: requireOperationRef("test operation", "operation:one")
  },
  analysisKindRef: analysisKindRef("nmr"),
  description: requireJobDescription(
    "test description",
    "Proton reference calculation"
  ),
  specification: JSON.stringify({ charge: 0, basis: "sto-3g" })
} as const;
const SCOPE: ProjectRequestScope = Object.freeze({
  apiOrigin: API_CLIENT.origin,
  credentialRevision: 1,
  principalRef: ACTOR_REF,
  projectRef: projectRef("project:alpha")
});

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

function committedResult(
  attempt: PreparedJobCreateAttempt,
  httpStatus: 200 | 201 = 201
): Extract<JobCreateResult, { status: "committed" }> {
  return {
    status: "committed",
    httpStatus,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: attempt.actorRef,
      analysisKindRef: attempt.draft.analysisKindRef,
      createdAt: "2026-08-03T00:00:00Z",
      jobRef: attempt.draft.identity.jobRef,
      operationRef: attempt.draft.identity.operationRef,
      projectRef: attempt.projectRef,
      replayed: httpStatus === 200,
      requestFingerprint: requireSha256Fingerprint(
        "request fingerprint",
        `sha256:${"a".repeat(64)}`
      ),
      specificationFingerprint: requireSha256Fingerprint(
        "specification fingerprint",
        `sha256:${"b".repeat(64)}`
      )
    }
  };
}

function signedContext(
  input: Parameters<SignedRequestPreparer["json"]>[0]
): Rfc9421SignedRequest<"POST", string> {
  return {
    method: "POST",
    url: input.url,
    headers: {
      "Content-Type": "application/json",
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    },
    body: input.body
  } as unknown as Rfc9421SignedRequest<"POST", string>;
}


function signedGetContext(
  input: Parameters<SignedRequestPreparer["get"]>[0]
): Rfc9421SignedRequest<"GET", undefined> {
  return {
    method: "GET",
    url: input.url,
    headers: {
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    }
  } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function requestPreparer() {
  return {
    get: vi.fn(async (input) => signedGetContext(input)),
    put: vi.fn(),
    json: vi.fn(async (input) => signedContext(input))
  } as unknown as SignedRequestPreparer & {
    json: ReturnType<typeof vi.fn<SignedRequestPreparer["json"]>>;
  };
}

function correlationPreparer(
  change: "url" | "body" | "bodyless"
): ReturnType<typeof requestPreparer> {
  const actual = createSignedRequestPreparer({
    buildSigningMaterial: (input) => buildRfc9421SigningMaterial({
      ...input,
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

function editingController(): JobCreateController {
  return createJobCreateController({
    workflow: createJobCreateWorkflow(DRAFT),
    observation: { status: "idle" }
  });
}

function preparedAttempt(): PreparedJobCreateAttempt {
  return prepareJobCreateAttempt({
    actorRef: ACTOR_REF,
    apiClient: API_CLIENT,
    draft: DRAFT,
    projectRef: SCOPE.projectRef
  });
}

function retryController(
  tag: "rejected" | "unconfirmed" = "rejected"
): JobCreateController {
  const attempt = preparedAttempt();
  const workflow: JobCreateWorkflow = tag === "rejected"
    ? {
        tag,
        attempt,
        rejection: { httpStatus: 409, title: "Conflict" }
      }
    : {
        tag,
        attempt,
        uncertainty: {
          cause: "network-error",
          message: "The original outcome is unknown."
        }
      };
  return createJobCreateController({
    workflow,
    observation: { status: "idle" }
  });
}

function committedController(): JobCreateController {
  const attempt = preparedAttempt();
  const result = committedResult(attempt);
  return createJobCreateController({
    workflow: {
      tag: "committed",
      attempt,
      httpStatus: result.httpStatus,
      response: result.response
    },
    observation: { status: "idle" }
  });
}

function matchingCommittedRead(
  controller: JobCreateController
): Extract<JobReadResult, { status: "success" }> {
  const workflow = controller.read().workflow;
  if (workflow.tag !== "committed") {
    throw new Error("Expected committed Job-create workflow.");
  }
  const receipt = workflow.response;
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: {
        submitterRef: receipt.submitterRef,
        analysisKindRef: receipt.analysisKindRef,
        createdAt: receipt.createdAt,
        description: requireJobDescription("current description", "Current"),
        jobRef: receipt.jobRef,
        operationRef: receipt.operationRef,
        projectRef: receipt.projectRef,
        requestFingerprint: receipt.requestFingerprint,
        specificationFingerprint: receipt.specificationFingerprint,
        state: "submitted"
      },
      specification: workflow.attempt.draft.specification
    }
  };
}

function setup(
  controller: JobCreateController = editingController(),
  preparer = requestPreparer(),
  options: Readonly<{
    runJobRead?: (request: unknown) => Promise<JobReadResult>;
    applyCommittedJobSelection?: ReturnType<typeof vi.fn>;
  }> = {}
) {
  const runtime = createSignedRequestRuntime(() => "2026-08-03T00:00:00Z");
  const release = vi.fn(runtime.release);
  const cancel = vi.fn(runtime.cancel);
  const publishHandoff = vi.fn(runtime.publishHandoff);
  const publishSettlement = vi.fn(runtime.publishSettlement);
  const signedRequests = {
    begin: () => runtime.begin("job-create"),
    isCurrent: runtime.isCurrent,
    release,
    publishHandoff,
    publishSettlement
  };
  const observationRequests = {
    cancelCurrent: () => cancel("job-create-observation"),
    begin: () => runtime.begin("job-create-observation"),
    executeRead: runtime.executeRead
  };
  const runJobCreate = vi.fn<
    (request: SignedJobCreateRequest) => Promise<JobCreateResult>
  >(async (_request) => {
    const workflow = controller.read().workflow;
    if (workflow.tag !== "awaiting-confirmation") {
      throw new Error("Runner entered before semantic handoff.");
    }
    return committedResult(workflow.attempt);
  });
  const runJobRead = vi.fn(options.runJobRead ?? (async () => {
    throw new Error("unused Job-read runner");
  }));
  const applyCommittedJobSelection =
    options.applyCommittedJobSelection ?? vi.fn();
  const armTabLocalRecovery = vi.fn();
  let currentCredential: AdmittedSigningCredential | null = credential;
  let credentialRevision = 1;
  let credentialImportOpen = false;
  let apiClient = API_CLIENT;
  let currentScope: ProjectRequestScope | undefined = SCOPE;
  let analysisKindAdmitted = true;
  const coordinator = createJobCreateCoordinator({
    controller,
    signedRequests,
    observationRequests,
    signedRequestPreparer: {
      sign: (input) => preparer.json({
        method: "POST",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    readRequestPreparer: {
      sign: (input) => preparer.get(input)
    },
    runJobCreate,
    runJobRead,
    armTabLocalRecovery,
    readCredentialAuthority: () => ({
      credential: currentCredential,
      credentialRevision,
      credentialImportOpen
    }),
    readApiClient: () => apiClient,
    readCurrentProjectScope: () => currentScope,
    credentialIsUsable: (candidate, origin) =>
      candidate !== null && origin.startsWith("https://"),
    analysisKindIsAdmitted: () => analysisKindAdmitted,
    applyObservedJobSelection: vi.fn(),
    applyCommittedJobSelection
  });
  const admission = (): AdmittedInitialJobCreate => {
    const workflow = controller.read().workflow;
    if (workflow.tag !== "editing") {
      throw new Error("Expected an editable Job-create workflow.");
    }
    return {
      workflow,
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
    release,
    cancel,
    publishHandoff,
    publishSettlement,
    preparer,
    runJobCreate,
    runJobRead,
    applyCommittedJobSelection,
    armTabLocalRecovery,
    admission,
    setCredential(next: AdmittedSigningCredential | null, revision: number) {
      currentCredential = next;
      credentialRevision = revision;
    },
    setCredentialImportOpen(next: boolean) {
      credentialImportOpen = next;
    },
    setApiClient(next: typeof API_CLIENT) {
      apiClient = next;
    },
    setScope(next: ProjectRequestScope | undefined) {
      currentScope = next;
    },
    setAnalysisKindAdmitted(next: boolean) {
      analysisKindAdmitted = next;
    }
  };
}

function retryCandidate(controller: JobCreateController): JobCreateRetryCandidate {
  const workflow = controller.read().workflow;
  if (workflow.tag !== "rejected" && workflow.tag !== "unconfirmed") {
    throw new Error("Expected a retry candidate.");
  }
  return workflow;
}

describe("Job-create coordinator", () => {
  it("constructs without effects and rejects a stale admitted candidate", async () => {
    const test = setup();
    const candidate = test.admission();
    const notify = vi.fn();
    test.controller.subscribe(notify);

    expect(test.release).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    await test.coordinator.submitInitial({
      ...candidate,
      workflow: { ...candidate.workflow }
    });

    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.release).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("reads and binds a committed receipt before selecting its Job", async () => {
    const controller = committedController();
    const read = matchingCommittedRead(controller);
    const applyCommittedJobSelection = vi.fn();
    const test = setup(controller, requestPreparer(), {
      runJobRead: async () => read,
      applyCommittedJobSelection
    });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") {
      throw new Error("Expected committed Job-create workflow.");
    }

    expect(test.coordinator.openCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(applyCommittedJobSelection).toHaveBeenCalledWith(
      candidate,
      read.response
    ));
    expect(test.runtime.readHistory()[0]?.snapshot.owner)
      .toBe("job-create-observation");
    expect(test.preparer.get).toHaveBeenCalledWith(expect.objectContaining({
      url: `https://api.example.test/v1/jobs/${candidate.response.jobRef}`
    }));

    const conflicting = {
      ...read,
      response: {
        ...read.response,
        job: {
          ...read.response.job,
          submitterRef: requirePrincipalRef("other submitter", "principal:other")
        }
      }
    } satisfies JobReadResult;
    const conflictApply = vi.fn();
    const conflict = setup(committedController(), requestPreparer(), {
      runJobRead: async () => conflicting,
      applyCommittedJobSelection: conflictApply
    });
    const conflictCandidate = conflict.controller.read().workflow;
    if (conflictCandidate.tag !== "committed") {
      throw new Error("Expected committed Job-create workflow.");
    }
    expect(conflict.coordinator.openCommitted(conflictCandidate)).toBe(true);
    await vi.waitFor(() => expect(conflict.runJobRead).toHaveBeenCalledOnce());
    expect(conflictApply).not.toHaveBeenCalled();
  });

  it("records invalid initial preparation without allocating a request or evidence", async () => {
    const controller = createJobCreateController({
      workflow: createJobCreateWorkflow({ ...DRAFT, identity: null }),
      observation: { status: "idle" }
    });
    const test = setup(controller);

    await test.coordinator.submitInitial(test.admission());

    expect(controller.read().workflow).toMatchObject({
      tag: "editing",
      issue: expect.stringContaining("No request was sent.")
    });
    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.release).not.toHaveBeenCalled();
  });

  it("retains the exact prepared attempt and orders handoff before runner entry", async () => {
    const order: string[] = [];
    const controller = editingController();
    const beginSigning = controller.beginSigning;
    const recordHandoff = controller.recordHandoff;
    let exactSigning: ReturnType<JobCreateController["beginSigning"]>;
    const orderedController = {
      ...controller,
      beginSigning(candidate, attempt) {
        exactSigning = beginSigning(candidate, attempt);
        return exactSigning;
      },
      recordHandoff(candidate) {
        expect(candidate).toBe(exactSigning);
        order.push("semantic");
        return recordHandoff(candidate);
      }
    } satisfies JobCreateController;
    const test = setup(orderedController);
    test.publishHandoff.mockImplementation((snapshot, request) => {
      order.push("evidence");
      return test.runtime.publishHandoff(snapshot, request);
    });
    test.armTabLocalRecovery.mockImplementation(() => order.push("arm"));
    test.runJobCreate.mockImplementation(async () => {
      order.push("runner");
      const workflow = test.controller.read().workflow;
      if (workflow.tag !== "awaiting-confirmation") {
        throw new Error("Runner entered before semantic handoff.");
      }
      expect(test.runtime.readHistory()).toHaveLength(1);
      return committedResult(workflow.attempt);
    });

    await test.coordinator.submitInitial(test.admission());

    expect(order).toEqual(["semantic", "evidence", "arm", "runner"]);
    expect(test.controller.read().workflow.tag).toBe("committed");
    const workflow = test.controller.read().workflow;
    if (workflow.tag !== "committed") throw new Error("Expected commit.");
    expect(workflow.attempt.body).toBe(
      test.runJobCreate.mock.calls[0]![0].signedRequest.body
    );
    expect(workflow.attempt.url).toBe(
      test.runJobCreate.mock.calls[0]![0].signedRequest.url
    );
    expect(test.publishSettlement).toHaveBeenCalledOnce();
    expect(test.runtime.readHistory()).toHaveLength(1);
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("records signing and correlation failures without handoff", async () => {
    const test = setup();
    test.preparer.json.mockRejectedValue(
      new Error("signed request changed its body")
    );

    await test.coordinator.submitInitial(test.admission());

    expect(test.controller.read().workflow).toMatchObject({
      tag: "editing",
      issue: "Job creation could not be prepared. No request was sent."
    });
    expect(test.publishHandoff).not.toHaveBeenCalled();
    expect(test.armTabLocalRecovery).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.release).toHaveBeenCalledOnce();
  });

  it.each(["url", "body", "bodyless"] as const)(
    "rejects signed-request %s drift before handoff",
    async (change) => {
      const controller = editingController();
      const test = setup(controller, correlationPreparer(change));

      await test.coordinator.submitInitial(test.admission());

      expect(controller.read().workflow).toMatchObject({
        tag: "editing",
        issue: "Job creation could not be prepared. No request was sent."
      });
      expect(test.publishHandoff).not.toHaveBeenCalled();
      expect(test.runJobCreate).not.toHaveBeenCalled();
      expect(test.release).toHaveBeenCalledOnce();
    }
  );

  it("rejects an unusable initial credential before signing", async () => {
    const test = setup();
    const insecureClient = createApiClient({
      nmrApiOrigin: "http://api.example.test"
    });
    const workflow = test.controller.read().workflow;
    if (workflow.tag !== "editing") throw new Error("Expected editing.");

    await test.coordinator.submitInitial({
      workflow,
      credential,
      credentialRevision: 1,
      apiClient: insecureClient,
      scope: { ...SCOPE, apiOrigin: insecureClient.origin }
    });

    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.controller.read().workflow).toMatchObject({
      tag: "editing",
      issue: expect.stringContaining("valid HTTPS signing credential")
    });
    expect(test.release).toHaveBeenCalledOnce();
  });

  it.each([
    "credential-object",
    "credential-revision",
    "credential-import",
    "api-origin",
    "project-scope",
    "analysis-kind"
  ] as const)("rejects changed %s authority before handoff", async (change) => {
    const test = setup();
    const signing = deferred<Rfc9421SignedRequest<"POST", string>>();
    test.preparer.json.mockImplementation(() => signing.promise);
    const operation = test.coordinator.submitInitial(test.admission());
    await vi.waitFor(() => expect(test.preparer.json).toHaveBeenCalledOnce());
    const input = test.preparer.json.mock.calls[0]![0];
    if (change === "credential-object") {
      test.setCredential({ ...credential }, 1);
    } else if (change === "credential-revision") {
      test.setCredential(credential, 2);
    } else if (change === "credential-import") {
      test.setCredentialImportOpen(true);
    } else if (change === "api-origin") {
      test.setApiClient(createApiClient({
        nmrApiOrigin: "https://next-api.example.test"
      }));
    } else if (change === "project-scope") {
      test.setScope({ ...SCOPE, projectRef: projectRef("project:next") });
    } else {
      test.setAnalysisKindAdmitted(false);
    }
    signing.resolve(signedContext(input));
    await operation;

    expect(test.controller.read().workflow).toMatchObject({
      tag: "editing",
      issue: "Job creation authority changed before handoff. No request was sent."
    });
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.publishHandoff).not.toHaveBeenCalled();
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("does not hand off a canceled deferred signing result", async () => {
    const test = setup();
    const signing = deferred<Rfc9421SignedRequest<"POST", string>>();
    test.preparer.json.mockImplementation(() => signing.promise);
    const operation = test.coordinator.submitInitial(test.admission());
    await vi.waitFor(() => expect(test.preparer.json).toHaveBeenCalledOnce());
    const input = test.preparer.json.mock.calls[0]![0];
    test.runtime.cancel("job-create");
    signing.resolve(signedContext(input));
    await operation;

    expect(test.publishHandoff).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("does not run when semantic or evidence handoff is rejected", async () => {
    const semantic = setup();
    const semanticController = {
      ...semantic.controller,
      recordHandoff: vi.fn(() => undefined)
    } satisfies JobCreateController;
    const semanticTest = setup(semanticController);
    await semanticTest.coordinator.submitInitial(semanticTest.admission());
    expect(semanticTest.publishHandoff).not.toHaveBeenCalled();
    expect(semanticTest.runJobCreate).not.toHaveBeenCalled();
    expect(semanticTest.release).toHaveBeenCalledOnce();

    const evidence = setup();
    evidence.publishHandoff.mockReturnValue(false);
    await evidence.coordinator.submitInitial(evidence.admission());
    expect(evidence.armTabLocalRecovery).not.toHaveBeenCalled();
    expect(evidence.runJobCreate).not.toHaveBeenCalled();
    expect(evidence.release).toHaveBeenCalledOnce();
  });

  it("preserves thrown-runner uncertainty without retaining its error", async () => {
    const test = setup();
    test.runJobCreate.mockRejectedValue(
      new Error("private transport implementation detail")
    );

    await test.coordinator.submitInitial(test.admission());

    expect(test.controller.read().workflow).toMatchObject({
      tag: "unconfirmed",
      uncertainty: {
        cause: "port-threw",
        message: expect.stringContaining("no outcome was received")
      }
    });
    expect(JSON.stringify(test.controller.read())).not.toContain("private");
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "client",
      cause: "port-failure",
      message: "The API may have received the submission, but no outcome was received. The Job may have been created."
    });
    expect(test.release).toHaveBeenCalledOnce();
  });

  it.each([
    ["replayed commit", (attempt: PreparedJobCreateAttempt): JobCreateResult =>
      committedResult(attempt, 200), "committed"],
    ["definitive rejection", (): JobCreateResult => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Conflict" },
      problemSource: "problem-json"
    }), "rejected"],
    ["classified uncertainty", (): JobCreateResult => ({
      status: "unconfirmed",
      cause: "timeout",
      message: "The outcome is unknown."
    }), "unconfirmed"]
  ] as const)("settles a %s result and its existing evidence entry", async (
    _case,
    resultFor,
    expectedTag
  ) => {
    const test = setup();
    test.runJobCreate.mockImplementation(async () => {
      const workflow = test.controller.read().workflow;
      if (workflow.tag !== "awaiting-confirmation") {
        throw new Error("Expected awaiting workflow.");
      }
      return resultFor(workflow.attempt);
    });

    await test.coordinator.submitInitial(test.admission());

    expect(test.controller.read().workflow.tag).toBe(expectedTag);
    expect(test.runtime.readHistory()).toHaveLength(1);
    expect(test.publishSettlement).toHaveBeenCalledOnce();
    expect(test.publishSettlement.mock.calls[0]![1]).toBe(
      test.publishHandoff.mock.calls[0]![1]
    );
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("does not overwrite settled evidence when cancellation follows settlement", async () => {
    const test = setup();

    await test.coordinator.submitInitial(test.admission());
    const settled = test.runtime.readHistory()[0]!.snapshot;
    test.runtime.cancel("job-create");

    expect(test.runtime.readHistory()[0]!.snapshot).toBe(settled);
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).not.toMatchObject({
      cause: "stopped-waiting"
    });
  });

  it("suppresses a late runner result after stop-waiting", async () => {
    const test = setup();
    const pending = deferred<JobCreateResult>();
    test.runJobCreate.mockImplementation(() => pending.promise);
    const operation = test.coordinator.submitInitial(test.admission());
    await vi.waitFor(() => expect(test.runJobCreate).toHaveBeenCalledOnce());
    const awaiting = test.controller.read().workflow;
    if (awaiting.tag !== "awaiting-confirmation") {
      throw new Error("Expected awaiting workflow.");
    }
    test.controller.stopWaiting(awaiting);
    test.runtime.cancel("job-create");
    pending.resolve(committedResult(awaiting.attempt));
    await operation;

    expect(test.controller.read().workflow.tag).toBe("unconfirmed");
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "stopped-waiting"
    });
    expect(test.publishSettlement).not.toHaveBeenCalled();
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("admits only an exact retry and preserves its URL, body, and identity", async () => {
    const controller = retryController();
    const test = setup(controller);
    const candidate = retryCandidate(controller);
    const structuralCopy = { ...candidate } as JobCreateRetryCandidate;

    await test.coordinator.retryExact(structuralCopy);
    expect(test.cancel).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();

    test.setScope(undefined);
    await test.coordinator.retryExact(candidate);

    expect(test.cancel).toHaveBeenCalledWith("job-create-observation");
    expect(test.runJobCreate).toHaveBeenCalledOnce();
    const request = test.runJobCreate.mock.calls[0]![0];
    expect(request.signedRequest.url).toBe(candidate.attempt.url);
    expect(request.signedRequest.body).toBe(candidate.attempt.body);
    const settled = controller.read().workflow;
    if (settled.tag !== "committed") throw new Error("Expected commit.");
    expect(settled.attempt.draft.identity).toEqual(
      candidate.attempt.draft.identity
    );
  });

  it("cancels no observation while retry admission is blocked", async () => {
    const controller = retryController();
    const test = setup(controller);
    test.setCredentialImportOpen(true);

    await test.coordinator.retryExact(retryCandidate(controller));

    expect(test.cancel).not.toHaveBeenCalled();
    expect(test.preparer.json).not.toHaveBeenCalled();
    expect(test.runJobCreate).not.toHaveBeenCalled();
  });

  it.each(["origin", "actor", "credential-import"] as const)(
    "blocks an exact retry when current %s authority is unavailable",
    async (blocked) => {
      const controller = retryController();
      const test = setup(controller);
      if (blocked === "origin") {
        test.setApiClient(createApiClient({
          nmrApiOrigin: "https://next-api.example.test"
        }));
      } else if (blocked === "actor") {
        test.setCredential({
          ...credential,
          principalRef: requirePrincipalRef(
            "other actor",
            "principal:user:other"
          )
        }, 1);
      } else {
        test.setCredentialImportOpen(true);
      }

      await test.coordinator.retryExact(retryCandidate(controller));

      expect(test.cancel).not.toHaveBeenCalled();
      expect(test.preparer.json).not.toHaveBeenCalled();
      expect(test.runJobCreate).not.toHaveBeenCalled();
    }
  );

  it.each(["signing", "runner-throw", "rejected"] as const)(
    "preserves prior uncertainty when an unconfirmed retry has a %s failure",
    async (failure) => {
      const controller = retryController("unconfirmed");
      const test = setup(controller);
      const candidate = retryCandidate(controller);
      if (candidate.tag !== "unconfirmed") {
        throw new Error("Expected an unconfirmed retry candidate.");
      }
      if (failure === "signing") {
        test.preparer.json.mockRejectedValue(new Error("signing failed"));
      } else if (failure === "runner-throw") {
        test.runJobCreate.mockRejectedValue(new Error("port failed"));
      } else {
        test.runJobCreate.mockResolvedValue({
          status: "rejected",
          httpStatus: 409,
          problem: { status: 409, title: "Conflict" },
          problemSource: "problem-json"
        });
      }

      await test.coordinator.retryExact(candidate);

      expect(controller.read().workflow).toMatchObject({
        tag: "unconfirmed",
        uncertainty: candidate.uncertainty,
        retryIssue: expect.any(String)
      });
      expect(test.release).toHaveBeenCalledOnce();
    }
  );

  it("cannot release an older operation over a newer request", async () => {
    const test = setup();
    const pending = deferred<JobCreateResult>();
    test.runJobCreate.mockImplementation(() => pending.promise);
    const operation = test.coordinator.submitInitial(test.admission());
    await vi.waitFor(() => expect(test.runJobCreate).toHaveBeenCalledOnce());
    const awaiting = test.controller.read().workflow;
    if (awaiting.tag !== "awaiting-confirmation") {
      throw new Error("Expected awaiting workflow.");
    }
    test.controller.stopWaiting(awaiting);
    const newer = test.runtime.begin("job-create");
    pending.resolve(committedResult(awaiting.attempt));
    await operation;

    expect(test.runtime.isCurrent(newer)).toBe(true);
    expect(newer.lease.signal.aborted).toBe(false);
    expect(test.release).toHaveBeenCalledOnce();
  });
});
