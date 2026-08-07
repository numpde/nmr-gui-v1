import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type { JobCreateResult, SignedJobCreateRequest } from "../../../src/api/job-create";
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
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import {
  createJobCreateCoordinator,
  type AdmittedInitialJobCreate
} from "../../../src/features/workspace/coordinators/job-create-coordinator";
import {
  createJobCreateController,
  type JobCreateController,
  type JobCreateRetryCandidate
} from "../../../src/features/workspace/job-create-controller";
import { prepareJobCreateAttempt } from "../../../src/features/workspace/job-create-request-preparation";
import {
  createJobCreateWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";

const ACTOR = requirePrincipalRef("test actor", "principal:user:test-user");
const API_CLIENT = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const PROJECT = projectRef("project:alpha");
const OPERATION = requireOperationRef("test operation", "operation:one");
const JOB = requireJobRef("server Job", "job:server-assigned");
const ANALYSIS_KIND = analysisKindRef("nmr");
const DRAFT = Object.freeze({
  identity: Object.freeze({ operationRef: OPERATION }),
  analysisKindRef: ANALYSIS_KIND,
  description: requireJobDescription("test description", "Proton reference"),
  specification: "1H NMR"
});
const SCOPE: ProjectRequestScope = Object.freeze({
  apiOrigin: API_CLIENT.origin,
  credentialRevision: 1,
  principalRef: ACTOR,
  projectRef: PROJECT
});
const REQUEST_FINGERPRINT = requireSha256Fingerprint(
  "request fingerprint",
  `sha256:${"a".repeat(64)}`
);
const SPECIFICATION_FINGERPRINT = requireSha256Fingerprint(
  "specification fingerprint",
  `sha256:${"b".repeat(64)}`
);

let credential: ImportedSigningCredential & { principalRef: typeof ACTOR };

beforeAll(async () => {
  credential = {
    ...(await importClientSigningJson(CLIENT_SIGNING_JSON)),
    principalRef: ACTOR
  };
});

function editingController(): JobCreateController {
  return createJobCreateController({ workflow: createJobCreateWorkflow(DRAFT) });
}

function attempt(): PreparedJobCreateAttempt {
  return prepareJobCreateAttempt({
    actorRef: ACTOR,
    apiClient: API_CLIENT,
    draft: DRAFT,
    projectRef: PROJECT
  });
}

function committedResult(
  prepared: PreparedJobCreateAttempt,
  httpStatus: 200 | 201 = 201
): Extract<JobCreateResult, { status: "committed" }> {
  return {
    status: "committed",
    httpStatus,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: ACTOR,
      analysisKindRef: ANALYSIS_KIND,
      createdAt: "2026-08-07T10:00:00Z",
      jobRef: JOB,
      operationRef: prepared.draft.identity.operationRef,
      projectRef: PROJECT,
      replayed: httpStatus === 200,
      requestFingerprint: REQUEST_FINGERPRINT,
      specificationFingerprint: SPECIFICATION_FINGERPRINT
    }
  };
}

function committedController(): JobCreateController {
  const prepared = attempt();
  const result = committedResult(prepared);
  return createJobCreateController({
    workflow: {
      tag: "committed",
      attempt: prepared,
      httpStatus: result.httpStatus,
      response: result.response
    }
  });
}

function retryController(): JobCreateController {
  return createJobCreateController({
    workflow: {
      tag: "unconfirmed",
      attempt: attempt(),
      uncertainty: { cause: "network-error", message: "Outcome unknown." }
    }
  });
}

function signedPost(url: string, body: string): Rfc9421SignedRequest<"POST", string> {
  return {
    method: "POST",
    url,
    headers: {
      "Content-Type": "application/json",
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    },
    body
  } as unknown as Rfc9421SignedRequest<"POST", string>;
}

function signedGet(url: string): Rfc9421SignedRequest<"GET", undefined> {
  return {
    method: "GET",
    url,
    headers: {
      "Signature-Input": "[signed]",
      Signature: "[signed]"
    }
  } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function setup(
  controller: JobCreateController = editingController(),
  options: Readonly<{
    runJobCreate?: (request: SignedJobCreateRequest) => Promise<JobCreateResult>;
    runJobRead?: (request: unknown) => Promise<JobReadResult>;
  }> = {}
) {
  const runtime = createSignedRequestRuntime(() => "2026-08-07T10:00:00Z");
  const signPost = vi.fn(async (input: {
    credential: AdmittedSigningCredential;
    url: string;
    body: string;
    expectedApiOrigin: string;
  }) => signedPost(input.url, input.body));
  const signGet = vi.fn(async (input: {
    credential: AdmittedSigningCredential;
    url: string;
    expectedApiOrigin: string;
  }) => signedGet(input.url));
  const runJobCreate = vi.fn(options.runJobCreate ?? (async (request) => {
    const workflow = controller.read().workflow;
    if (workflow.tag !== "awaiting-confirmation") {
      throw new Error("Expected semantic handoff before transport.");
    }
    return committedResult(workflow.attempt);
  }));
  const runJobRead = vi.fn(options.runJobRead ?? (async () => {
    throw new Error("Unexpected Job read.");
  }));
  const applyCommittedJobSelection = vi.fn();
  const armTabLocalRecovery = vi.fn();
  let currentCredential: AdmittedSigningCredential | null = credential;
  let currentApiClient = API_CLIENT;
  let currentScope: ProjectRequestScope | undefined = SCOPE;

  const coordinator = createJobCreateCoordinator({
    controller,
    signedRequests: {
      begin: () => runtime.begin("job-create"),
      isCurrent: runtime.isCurrent,
      release: runtime.release,
      publishHandoff: runtime.publishHandoff,
      publishSettlement: runtime.publishSettlement
    },
    readRequests: {
      begin: () => runtime.begin("job-create-read"),
      executeRead: runtime.executeRead
    },
    signedRequestPreparer: { sign: signPost },
    readRequestPreparer: { sign: signGet },
    runJobCreate,
    runJobRead,
    armTabLocalRecovery,
    readCredentialAuthority: () => ({
      credential: currentCredential,
      credentialRevision: 1,
      credentialImportOpen: false
    }),
    readApiClient: () => currentApiClient,
    readCurrentProjectScope: () => currentScope,
    credentialIsUsable: (candidate, origin) =>
      candidate !== null && origin.startsWith("https://"),
    analysisKindIsAdmitted: () => true,
    applyCommittedJobSelection
  });

  function admission(): AdmittedInitialJobCreate {
    const workflow = controller.read().workflow;
    if (workflow.tag !== "editing") throw new Error("Expected editing workflow.");
    return {
      workflow,
      credential,
      credentialRevision: 1,
      apiClient: API_CLIENT,
      scope: SCOPE
    };
  }

  return {
    controller,
    coordinator,
    runtime,
    signPost,
    signGet,
    runJobCreate,
    runJobRead,
    applyCommittedJobSelection,
    armTabLocalRecovery,
    admission,
    setCredential(next: AdmittedSigningCredential | null) {
      currentCredential = next;
    },
    setApiClient(next: typeof API_CLIENT) {
      currentApiClient = next;
    },
    setScope(next: ProjectRequestScope | undefined) {
      currentScope = next;
    }
  };
}

function retryCandidate(controller: JobCreateController): JobCreateRetryCandidate {
  const workflow = controller.read().workflow;
  if (workflow.tag !== "rejected" && workflow.tag !== "unconfirmed") {
    throw new Error("Expected retry candidate.");
  }
  return workflow;
}

function matchingRead(controller: JobCreateController): Extract<JobReadResult, { status: "success" }> {
  const workflow = controller.read().workflow;
  if (workflow.tag !== "committed") throw new Error("Expected committed workflow.");
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: {
        submitterRef: workflow.response.submitterRef,
        analysisKindRef: workflow.response.analysisKindRef,
        createdAt: workflow.response.createdAt,
        description: requireJobDescription("current description", "Changed later"),
        jobRef: workflow.response.jobRef,
        operationRef: workflow.response.operationRef,
        projectRef: workflow.response.projectRef,
        requestFingerprint: workflow.response.requestFingerprint,
        specificationFingerprint: workflow.response.specificationFingerprint,
        state: "open"
      },
      specification: workflow.attempt.draft.specification
    }
  };
}

describe("Job-create coordinator", () => {
  it("submits the prepared operation-only request and arms tab-local recovery after handoff", async () => {
    const test = setup();
    await test.coordinator.submitInitial(test.admission());

    expect(test.signPost).toHaveBeenCalledOnce();
    expect(test.signPost.mock.calls[0]![0].body).not.toContain("job_ref");
    expect(test.runJobCreate).toHaveBeenCalledOnce();
    expect(test.armTabLocalRecovery).toHaveBeenCalledOnce();
    expect(test.controller.read().workflow).toMatchObject({
      tag: "committed",
      response: { jobRef: JOB, operationRef: OPERATION }
    });
  });

  it("retries only the exact preserved request even without a current project scope", async () => {
    const controller = retryController();
    const candidate = retryCandidate(controller);
    const test = setup(controller);
    test.setScope(undefined);

    await test.coordinator.retryExact(candidate);

    expect(test.runJobCreate).toHaveBeenCalledOnce();
    const request = test.runJobCreate.mock.calls[0]![0];
    expect(request.signedRequest.url).toBe(candidate.attempt.url);
    expect(request.signedRequest.body).toBe(candidate.attempt.body);
    const settled = controller.read().workflow;
    if (settled.tag !== "committed") throw new Error("Expected committed retry.");
    expect(settled.attempt.draft.identity).toEqual(candidate.attempt.draft.identity);
  });

  it("does not retry when current signer or API origin no longer matches", async () => {
    const actorController = retryController();
    const actor = setup(actorController);
    actor.setCredential(null);
    await actor.coordinator.retryExact(retryCandidate(actorController));
    expect(actor.signPost).not.toHaveBeenCalled();
    expect(actor.runJobCreate).not.toHaveBeenCalled();

    const originController = retryController();
    const origin = setup(originController);
    origin.setApiClient(createApiClient({ nmrApiOrigin: "https://other.example.test" }));
    await origin.coordinator.retryExact(retryCandidate(originController));
    expect(origin.signPost).not.toHaveBeenCalled();
    expect(origin.runJobCreate).not.toHaveBeenCalled();
  });

  it("reads the authoritative current Job before applying a committed selection", async () => {
    const controller = committedController();
    const read = matchingRead(controller);
    const test = setup(controller, { runJobRead: async () => read });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.openCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(test.applyCommittedJobSelection).toHaveBeenCalledWith(
      candidate,
      read.response
    ));
    expect(test.signGet).toHaveBeenCalledWith(expect.objectContaining({
      url: `${API_CLIENT.origin}/v1/jobs/${JOB}`
    }));
    expect(test.runtime.readHistory().some((entry) => entry.snapshot.owner === "job-create-read"))
      .toBe(true);
  });

  it("does not apply a current Job that conflicts with immutable create provenance", async () => {
    const controller = committedController();
    const read = matchingRead(controller);
    const conflicting: JobReadResult = {
      ...read,
      response: {
        ...read.response,
        job: { ...read.response.job, operationRef: requireOperationRef("other", "operation:other") }
      }
    };
    const test = setup(controller, { runJobRead: async () => conflicting });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.openCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
    expect(test.applyCommittedJobSelection).not.toHaveBeenCalled();
  });

  it("rejects stale committed candidates without allocating a read", () => {
    const controller = committedController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.openCommitted({ ...candidate })).toBe(false);
    expect(test.runJobRead).not.toHaveBeenCalled();
  });
});
