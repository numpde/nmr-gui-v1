import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { applyWorkspaceUpdateEvent, applyCreatedJobObservation, type WorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
import { jobSelectionTarget, type JobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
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
  createJobCreateCoordinator
} from "../../../src/features/workspace/coordinators/job-create-coordinator";
import type { CommittedJobSelectionOutcome } from "../../../src/features/workspace/job-directory-consequence-executor";
import {
  createJobCreateController,
  type JobCreateController,
  type JobCreateRetryCandidate
} from "../../../src/features/workspace/job-create-controller";
import { prepareJobCreateAttempt } from "../../../src/features/workspace/job-create-request-preparation";
import {
  createJobCreateWorkflow,
  type JobCreateDraft,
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
const NEXT_OPERATION = requireOperationRef("next test operation", "operation:next");
const JOB = requireJobRef("server Job", "job:server-assigned");
const ANALYSIS_KIND = analysisKindRef("nmr");
const DRAFT = Object.freeze({
  identity: Object.freeze({ operationRef: OPERATION }),
  analysisKindSelection: { ref: ANALYSIS_KIND },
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

function attempt(draft: JobCreateDraft = DRAFT): PreparedJobCreateAttempt {
  return prepareJobCreateAttempt({
    actorRef: ACTOR,
    apiClient: API_CLIENT,
    draft,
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
      jobRead: { status: "pending" },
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
    committedSelectionOutcome?: CommittedJobSelectionOutcome;
  }> = {}
) {
  const runtime = createSignedRequestRuntime(() => "2026-08-07T10:00:00Z");
  const signPost = vi.fn(async (input: {
    credential: ImportedSigningCredential;
    url: string;
    body: string;
    expectedApiOrigin: string;
  }) => signedPost(input.url, input.body));
  const signGet = vi.fn(async (input: {
    credential: ImportedSigningCredential;
    url: string;
    expectedApiOrigin: string;
  }) => signedGet(input.url));
  const runJobCreate = vi.fn(options.runJobCreate ?? (async () => {
    const workflow = controller.read().workflow;
    if (workflow.tag !== "awaiting-confirmation") {
      throw new Error("Expected semantic handoff before transport.");
    }
    return committedResult(workflow.attempt);
  }));
  const runJobRead = vi.fn(options.runJobRead ?? (async () => {
    return matchingRead(controller);
  }));
  const applyCommittedJobSelection = vi.fn();
  const armTabLocalRecovery = vi.fn();
  const commandOrder: string[] = [];
  const cancelJobCreate = vi.fn(() => {
    commandOrder.push("cancel-create");
    runtime.cancel("job-create");
  });
  const beginJobCreate = vi.fn(() => runtime.begin("job-create"));
  const releaseJobCreate = vi.fn(runtime.release);
  const cancelJobCreateRead = vi.fn(() => {
    commandOrder.push("cancel-read");
    runtime.cancel("job-create-read");
  });
  const createIdentity = vi.fn(() => {
    commandOrder.push("create-identity");
    return Object.freeze({ operationRef: NEXT_OPERATION });
  });
  let currentCredential: AdmittedSigningCredential | null = credential;
  let credentialImportRunning = false;
  let currentApiClient = API_CLIENT;
  let currentScope: ProjectRequestScope | undefined = SCOPE;
  let projectRefreshRunning = false;
  let analysisKindAdmitted = true;
  let selectedTarget: JobSelectionTarget | undefined;
  const onUpdateEvent = vi.fn((event: WorkspaceUpdateEvent) => {
    applyWorkspaceUpdateEvent(event, workspaceUpdatePorts({
      createdJobs: {
        read: committed => coordinator.readCommitted(committed) }
    }));
  });
  const reportCommitted = vi.fn();
  const reportIssue = vi.fn();

  const coordinator: ReturnType<typeof createJobCreateCoordinator> = createJobCreateCoordinator({
    controller: {
      read: controller.read,
      editUserDraft: (...args) => {
        commandOrder.push("edit-draft");
        return controller.editUserDraft(...args);
      },
      startNew: (...args) => {
        commandOrder.push("start-new");
        return controller.startNew(...args);
      },
      deriveDraft: controller.deriveDraft,
      discardDraft: controller.discardDraft,
      recordPreparationFailure: controller.recordPreparationFailure,
      beginSigning: controller.beginSigning,
      retryDecision: controller.retryDecision,
      beginRetry: controller.beginRetry,
      recordSigningFailure: (...args) => {
        commandOrder.push("signing-failure");
        return controller.recordSigningFailure(...args);
      },
      recordHandoff: controller.recordHandoff,
      recordPortFailure: controller.recordPortFailure,
      recordSettled: controller.recordSettled,
      beginCommittedRead: controller.beginCommittedRead,
      recordCommittedReadFailure: controller.recordCommittedReadFailure,
      recordCommittedReadSuccess: controller.recordCommittedReadSuccess,
      stopWaiting: (...args) => {
        commandOrder.push("stop-waiting");
        return controller.stopWaiting(...args);
      }
    },
    signedRequests: {
      cancelCurrent: cancelJobCreate,
      begin: beginJobCreate,
      isCurrent: runtime.isCurrent,
      release: releaseJobCreate,
      publishHandoff: runtime.publishHandoff,
      publishSettlement: runtime.publishSettlement
    },
    readRequests: {
      cancelCurrent: cancelJobCreateRead,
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
      credentialImportRunning
    }),
    readApiClient: () => currentApiClient,
    readCurrentProjectScope: () => currentScope,
    readSelectedJobTarget: () => selectedTarget,
    projectRefreshIsRunning: () => projectRefreshRunning,
    credentialIsUsable: (candidate, origin) =>
      candidate !== null && origin.startsWith("https://"),
    analysisKindIsAdmitted: () => analysisKindAdmitted,
    createIdentity,
    applyCommittedJobSelection: (committed, response, scope, expectedSelection) => applyCreatedJobObservation({
      kind: "created-job-observed", committed, response, scope, expectedSelection
    }, workspaceUpdatePorts({ readProjectScope: () => currentScope,
      jobDirectory: { ...workspaceUpdatePorts().jobDirectory, applyCommittedJobSelection: (...args) => {
        applyCommittedJobSelection(...args);
        if (options.committedSelectionOutcome !== undefined) return options.committedSelectionOutcome;
        selectedTarget = jobSelectionTarget(SCOPE, args[1].job.jobRef);
        return { kind: "applied", target: selectedTarget };
      } }
    })),
    onUpdateEvent,
    reportCommitted,
    reportIssue
  });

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
    reportIssue,
    onUpdateEvent,
    cancelJobCreate,
    beginJobCreate,
    releaseJobCreate,
    cancelJobCreateRead,
    createIdentity,
    commandOrder,
    setSelectedTarget(next: JobSelectionTarget) { selectedTarget = next; },
    setCredential(next: AdmittedSigningCredential | null) {
      currentCredential = next;
    },
    setCredentialImportRunning(next: boolean) {
      credentialImportRunning = next;
    },
    setApiClient(next: typeof API_CLIENT) {
      currentApiClient = next;
    },
    setScope(next: ProjectRequestScope | undefined) {
      currentScope = next;
    },
    setProjectRefreshRunning(next: boolean) {
      projectRefreshRunning = next;
    },
    setAnalysisKindAdmitted(next: boolean) {
      analysisKindAdmitted = next;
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
  it("constructs an inert frozen command surface", () => {
    const test = setup();

    expect(Object.isFrozen(test.coordinator)).toBe(true);
    expect(test.commandOrder).toEqual([]);
    expect(test.cancelJobCreate).not.toHaveBeenCalled();
    expect(test.cancelJobCreateRead).not.toHaveBeenCalled();
    expect(test.createIdentity).not.toHaveBeenCalled();
  });

  it("owns exact draft edits and cancels preparation before mutation", () => {
    const test = setup();
    const candidate = test.controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    const request = test.runtime.begin("job-create");

    test.coordinator.editSpecification(candidate, "13C NMR");

    expect(request.lease.signal.aborted).toBe(true);
    expect(test.cancelJobCreate).toHaveBeenCalledOnce();
    expect(test.createIdentity).not.toHaveBeenCalled();
    expect(test.commandOrder).toEqual(["cancel-create", "edit-draft"]);
    expect(test.controller.read().workflow).toMatchObject({
      tag: "editing",
      draft: {
        specification: "13C NMR",
        description: candidate.draft.description
      }
    });
  });

  it("does not cancel or edit for a stale draft candidate", () => {
    const test = setup();
    const stale = test.controller.read().workflow;
    if (stale.tag !== "editing") throw new Error("Expected editing workflow.");
    test.controller.editUserDraft(
      stale,
      { description: "Current description" },
      test.createIdentity
    );
    test.cancelJobCreate.mockClear();
    test.createIdentity.mockClear();

    test.coordinator.editDescription(stale, "Detached description");

    expect(test.cancelJobCreate).not.toHaveBeenCalled();
    expect(test.createIdentity).not.toHaveBeenCalled();
    expect(test.controller.read().workflow).toMatchObject({
      draft: { description: "Current description" }
    });
  });

  it("does not replace an occupied draft or cancel its work", () => {
    const test = setup();
    const candidate = test.controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    const createRequest = test.runtime.begin("job-create");
    const readRequest = test.runtime.begin("job-create-read");

    expect(test.coordinator.deriveDraft(candidate, {
      analysisKindRef: ANALYSIS_KIND,
      description: "Replacement",
      specification: "Replacement input"
    }, () => true)).toBeUndefined();

    expect(createRequest.lease.signal.aborted).toBe(false);
    expect(readRequest.lease.signal.aborted).toBe(false);
    expect(test.cancelJobCreate).not.toHaveBeenCalled();
    expect(test.cancelJobCreateRead).not.toHaveBeenCalled();
    expect(test.createIdentity).not.toHaveBeenCalled();
    expect(test.controller.read().workflow).toBe(candidate);
  });

  it.each(["workflow", "source"])("does not cancel a newer read when %s changes during draft derivation", (changed) => {
    const controller = createJobCreateController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    const old = test.runtime.begin("job-create");
    test.runtime.begin("job-create-read");
    let sourceIsCurrent = true;
    let newerRead: ReturnType<typeof test.runtime.begin> | undefined;
    old.lease.signal.addEventListener("abort", () => {
      if (changed === "workflow") {
        const current = controller.read().workflow;
        if (current.tag !== "editing") throw new Error("Expected editing workflow.");
        controller.setAnalysisKind(current, ANALYSIS_KIND, test.createIdentity);
      } else sourceIsCurrent = false;
      newerRead = test.runtime.begin("job-create-read");
    });

    try {
      expect(test.coordinator.deriveDraft(candidate, { analysisKindRef: ANALYSIS_KIND, description: "Copied", specification: "Input" }, () => sourceIsCurrent)).toBeUndefined();
      expect(newerRead?.lease.signal.aborted).toBe(false);
    } finally {
      test.runtime.cancelAll();
    }
  });

  it("does not publish a derived draft if its source changes while allocating identity", () => {
    const controller = createJobCreateController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    let sourceIsCurrent = true;
    test.createIdentity.mockImplementation(() => {
      sourceIsCurrent = false;
      return { operationRef: NEXT_OPERATION };
    });

    expect(test.coordinator.deriveDraft(candidate, { analysisKindRef: ANALYSIS_KIND, description: "Copied", specification: "Input" }, () => sourceIsCurrent)).toBeUndefined();
    expect(controller.read().workflow).toBe(candidate);
  });

  it("starts a new draft only after canceling create and committed-read work", () => {
    const controller = committedController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");
    const createRequest = test.runtime.begin("job-create");
    const readRequest = test.runtime.begin("job-create-read");

    test.coordinator.startNew(candidate);

    expect(createRequest.lease.signal.aborted).toBe(true);
    expect(readRequest.lease.signal.aborted).toBe(true);
    expect(test.cancelJobCreate).toHaveBeenCalledOnce();
    expect(test.cancelJobCreateRead).toHaveBeenCalledOnce();
    expect(test.createIdentity).toHaveBeenCalledOnce();
    expect(test.commandOrder).toEqual([
      "cancel-create",
      "cancel-read",
      "create-identity",
      "start-new"
    ]);
    expect(controller.read().workflow).toMatchObject({
      tag: "editing",
      draft: { identity: { operationRef: NEXT_OPERATION } }
    });
  });

  it("cancels exact preparation without manufacturing uncertainty", () => {
    const test = setup();
    const editing = test.controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing workflow.");
    const signing = test.controller.beginSigning(editing, attempt(editing.draft));
    if (signing === undefined) throw new Error("Expected signing workflow.");
    const request = test.runtime.begin("job-create");

    test.coordinator.cancelPreparation(signing);

    expect(request.lease.signal.aborted).toBe(true);
    expect(test.commandOrder).toEqual([
      "cancel-create",
      "signing-failure"
    ]);
    expect(test.controller.read().workflow).toMatchObject({ tag: "editing" });
  });

  it("stops waiting only after canceling the exact handed-off request", () => {
    const test = setup();
    const editing = test.controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing workflow.");
    const signing = test.controller.beginSigning(editing, attempt(editing.draft));
    if (signing === undefined) throw new Error("Expected signing workflow.");
    const awaiting = test.controller.recordHandoff(signing);
    if (awaiting === undefined) throw new Error("Expected awaiting workflow.");
    const request = test.runtime.begin("job-create");

    test.coordinator.stopWaiting(awaiting);

    expect(request.lease.signal.aborted).toBe(true);
    expect(test.commandOrder).toEqual([
      "cancel-create",
      "stop-waiting"
    ]);
    expect(test.controller.read().workflow).toMatchObject({ tag: "unconfirmed" });
  });

  it("makes every detached command inert before cancellation or identity allocation", () => {
    const committedControllerInstance = committedController();
    const start = setup(committedControllerInstance);
    const committed = committedControllerInstance.read().workflow;
    if (committed.tag !== "committed") throw new Error("Expected committed workflow.");
    committedControllerInstance.startNew(committed, { operationRef: NEXT_OPERATION });
    start.commandOrder.length = 0;
    start.createIdentity.mockClear();
    start.coordinator.startNew(committed);
    expect(start.commandOrder).toEqual([]);
    expect(start.createIdentity).not.toHaveBeenCalled();

    const preparation = setup();
    const editing = preparation.controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing workflow.");
    const signing = preparation.controller.beginSigning(editing, attempt(editing.draft));
    if (signing === undefined) throw new Error("Expected signing workflow.");
    preparation.controller.recordSigningFailure(signing, "Detached.");
    preparation.commandOrder.length = 0;
    preparation.coordinator.cancelPreparation(signing);
    expect(preparation.commandOrder).toEqual([]);

    const waiting = setup();
    const waitingEditing = waiting.controller.read().workflow;
    if (waitingEditing.tag !== "editing") throw new Error("Expected editing workflow.");
    const waitingSigning = waiting.controller.beginSigning(waitingEditing, attempt(waitingEditing.draft));
    if (waitingSigning === undefined) throw new Error("Expected signing workflow.");
    const awaiting = waiting.controller.recordHandoff(waitingSigning);
    if (awaiting === undefined) throw new Error("Expected awaiting workflow.");
    waiting.controller.stopWaiting(awaiting);
    waiting.commandOrder.length = 0;
    waiting.coordinator.stopWaiting(awaiting);
    expect(waiting.commandOrder).toEqual([]);
  });

  it("admits and submits the current operation-only request", async () => {
    const test = setup();
    const candidate = test.controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");

    test.coordinator.submit(candidate);

    await vi.waitFor(() => expect(test.runJobCreate).toHaveBeenCalledOnce());

    expect(test.signPost).toHaveBeenCalledOnce();
    expect(test.beginJobCreate).toHaveBeenCalledOnce();
    expect(test.signPost.mock.calls[0]![0].body).not.toContain("job_ref");
    expect(test.runJobCreate).toHaveBeenCalledOnce();
    expect(test.armTabLocalRecovery).toHaveBeenCalledOnce();
    expect(test.controller.read().workflow).toMatchObject({
      tag: "committed",
      response: { jobRef: JOB, operationRef: OPERATION }
    });
    expect(test.reportIssue).not.toHaveBeenCalled();
  });

  it("preserves an empty analysis-input reason without signing", () => {
    const controller = createJobCreateController({
      workflow: createJobCreateWorkflow({ ...DRAFT, specification: "" })
    });
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");

    test.coordinator.submit(candidate);

    expect(controller.read().workflow).toMatchObject({
      tag: "editing",
      issue: {
        target: "analysis-input",
        reason: "empty"
      }
    });
    expect(test.signPost).not.toHaveBeenCalled();
  });

  it("blocks stale or unauthorized initial submission before preparation", () => {
    const cases: Array<(
      test: ReturnType<typeof setup>,
      candidate: ReturnType<JobCreateController["read"]>["workflow"]
    ) => void> = [
      (test, candidate) => {
        if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
        test.controller.editUserDraft(
          candidate,
          { description: "Current description" },
          test.createIdentity
        );
      },
      (test: ReturnType<typeof setup>) => test.setCredential(null),
      (test: ReturnType<typeof setup>) => test.setCredentialImportRunning(true),
      (test: ReturnType<typeof setup>) => test.setScope(undefined),
      (test: ReturnType<typeof setup>) => test.setProjectRefreshRunning(true),
      (test: ReturnType<typeof setup>) => test.setAnalysisKindAdmitted(false)
    ];

    for (const arrange of cases) {
      const test = setup();
      const candidate = test.controller.read().workflow;
      if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
      arrange(test, candidate);

      test.coordinator.submit(candidate);

      expect(test.signPost).not.toHaveBeenCalled();
      expect(test.beginJobCreate).not.toHaveBeenCalled();
      expect(test.runJobCreate).not.toHaveBeenCalled();
      expect(test.runtime.readHistory()).toEqual([]);
      expect(test.controller.read().workflow).not.toMatchObject({
        tag: "signing"
      });
    }
  });

  it("does not hand off when a publication observer retires the accepted signing snapshot", async () => {
    const test = setup();
    const candidate = test.controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    test.controller.subscribe(() => {
      const current = test.controller.read().workflow;
      if (current.tag === "signing") {
        test.controller.recordSigningFailure(current, "Signing retired by an observer");
      }
    });

    test.coordinator.submit(candidate);

    await vi.waitFor(() => expect(test.beginJobCreate).toHaveBeenCalledOnce());
    const request = test.beginJobCreate.mock.results[0]!.value;
    await vi.waitFor(() => expect(test.releaseJobCreate).toHaveBeenCalledWith(request));
    expect(test.runJobCreate).not.toHaveBeenCalled();
    expect(test.armTabLocalRecovery).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.controller.read().workflow.tag).toBe("editing");
  });

  it("retries only the exact preserved request even without a current project scope", async () => {
    const controller = retryController();
    const candidate = retryCandidate(controller);
    const test = setup(controller);
    test.setScope(undefined);

    test.coordinator.retry(candidate);
    await vi.waitFor(() => expect(test.runJobCreate).toHaveBeenCalledOnce());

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
    actor.coordinator.retry(retryCandidate(actorController));
    expect(actor.signPost).not.toHaveBeenCalled();
    expect(actor.runJobCreate).not.toHaveBeenCalled();

    const originController = retryController();
    const origin = setup(originController);
    origin.setApiClient(createApiClient({ nmrApiOrigin: "https://other.example.test" }));
    origin.coordinator.retry(retryCandidate(originController));
    expect(origin.signPost).not.toHaveBeenCalled();
    expect(origin.runJobCreate).not.toHaveBeenCalled();
  });

  it("reports a receipt without watching an unrelated Job", async () => {
    const controller = editingController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");
    test.coordinator.submit(candidate);
    await vi.waitFor(() => expect(controller.read().workflow.tag).toBe("committed"));
    expect(test.onUpdateEvent).toHaveBeenCalledWith({ kind: "job-created", committed: expect.objectContaining({ tag: "committed", jobRead: { status: "pending" } }) });
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
  });

  it("reads the authoritative current Job before applying a committed selection", async () => {
    const controller = committedController();
    const read = matchingRead(controller);
    const test = setup(controller, { runJobRead: async () => read });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.readCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(test.applyCommittedJobSelection)
      .toHaveBeenCalledWith(
        expect.objectContaining({ jobRead: { status: "running" } }),
        read.response,
        SCOPE,
        undefined
      ));
    expect(test.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "job-submitted", target: jobSelectionTarget(SCOPE, JOB) });
    expect(controller.read().workflow).toMatchObject({
      tag: "committed",
      jobRead: { status: "succeeded" }
    });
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

    expect(test.coordinator.readCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runJobRead).toHaveBeenCalledOnce());
    expect(test.applyCommittedJobSelection).not.toHaveBeenCalled();
    expect(controller.read().workflow).toMatchObject({
      tag: "committed",
      jobRead: {
        status: "failed",
        message: "The created Job details do not match the creation receipt."
      }
    });
  });

  it("retains the applied selection receipt across success-publication navigation", async () => {
    const controller = committedController();
    const test = setup(controller, { runJobRead: async () => matchingRead(controller) });
    const replacement = jobSelectionTarget(SCOPE, JOB);
    const unsubscribe = controller.subscribe(() => {
      const workflow = controller.read().workflow;
      if (workflow.tag === "committed" && workflow.jobRead.status === "succeeded") test.setSelectedTarget(replacement);
    });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");
    test.coordinator.readCommitted(candidate);
    await vi.waitFor(() => expect(test.onUpdateEvent).toHaveBeenCalledOnce());
    const event = test.onUpdateEvent.mock.calls[0]![0];
    expect(event.kind).toBe("job-submitted");
    if (event.kind !== "job-submitted") throw new Error("Expected accepted selection event.");
    expect(event.target).not.toBe(replacement);
    unsubscribe();
  });

  it("keeps a newer Job selection when the created Job read succeeds", async () => {
    const controller = committedController();
    const read = matchingRead(controller);
    const test = setup(controller, {
      runJobRead: async () => read,
      committedSelectionOutcome: "selection-changed"
    });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.readCommitted(candidate)).toBe(true);
    await vi.waitFor(() => expect(controller.read().workflow).toMatchObject({
      tag: "committed",
      jobRead: { status: "succeeded" }
    }));
    expect(test.onUpdateEvent).not.toHaveBeenCalled();
  });

  it("automatically reads a committed Job and retries an honest read failure", async () => {
    const controller = editingController();
    let attempts = 0;
    const test = setup(controller, {
      runJobRead: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("offline");
        return matchingRead(controller);
      }
    });
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing workflow.");

    test.coordinator.submit(candidate);
    await vi.waitFor(() => expect(controller.read().workflow).toMatchObject({
      tag: "committed",
      jobRead: { status: "failed", message: "Job details could not be loaded." }
    }));
    const failed = controller.read().workflow;
    if (failed.tag !== "committed") throw new Error("Expected committed workflow.");
    expect(test.coordinator.readCommitted(failed)).toBe(true);
    await vi.waitFor(() => expect(test.applyCommittedJobSelection)
      .toHaveBeenCalledOnce());
    expect(test.runJobRead).toHaveBeenCalledTimes(2);
    expect(test.onUpdateEvent).toHaveBeenCalledTimes(2);
    expect(controller.read().workflow).toMatchObject({
      tag: "committed",
      jobRead: { status: "succeeded" }
    });
  });

  it("rejects stale committed candidates without allocating a read", () => {
    const controller = committedController();
    const test = setup(controller);
    const candidate = controller.read().workflow;
    if (candidate.tag !== "committed") throw new Error("Expected committed workflow.");

    expect(test.coordinator.readCommitted({ ...candidate })).toBe(false);
    expect(test.runJobRead).not.toHaveBeenCalled();
  });
});
