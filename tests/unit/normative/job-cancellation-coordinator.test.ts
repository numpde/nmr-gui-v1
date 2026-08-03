import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_CANCELLATION_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type {
  JobCancellationResult,
  SignedJobCancellationRequest
} from "../../../src/api/job-cancellation";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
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
  createJobCancellationCoordinator
} from "../../../src/features/workspace/coordinators/job-cancellation-coordinator";
import {
  beginJobCancellationConfirmation,
  createJobCancellationController,
  type JobCancellationContext,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import {
  createSignedRequestPreparer,
  type SignedBodylessContext,
  type SignedRequestPreparer
} from "../../../src/features/workspace/signed-request-preparation";
import {
  createSignedRequestRuntime,
  type SignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  analysisKindRef,
  jobCancellationOperationRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const ACTOR_REF = principalRef("principal:user:test-user");
const JOB_REF = requireJobRef("test Job", "job:one");
const OTHER_JOB_REF = requireJobRef("other Job", "job:other");
const API_CLIENT = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});
const SCOPE: ProjectRequestScope = Object.freeze({
  apiOrigin: API_CLIENT.origin,
  credentialRevision: 1,
  principalRef: ACTOR_REF,
  projectRef: projectRef("project:alpha")
});
const FINGERPRINT = requireSha256Fingerprint(
  "test fingerprint",
  `sha256:${"a".repeat(64)}`
);
const SELECTED = selectJobSnapshot(SCOPE, {
  actorRef: ACTOR_REF,
  analysisKindRef: analysisKindRef("nmr"),
  createdAt: "2026-08-03T00:00:00Z",
  description: requireJobDescription("test description", "Description"),
  jobRef: JOB_REF,
  operationRef: requireOperationRef("test operation", "operation:one"),
  projectRef: SCOPE.projectRef,
  requestFingerprint: FINGERPRINT,
  specificationFingerprint: FINGERPRINT,
  state: "submitted"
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

function context(
  overrides: Partial<JobCancellationContext> = {}
): JobCancellationContext {
  return {
    apiOrigin: SCOPE.apiOrigin,
    actorRef: SCOPE.principalRef,
    scope: SCOPE,
    selectedJob: SELECTED,
    credentialReady: true,
    credentialImportOpen: false,
    ...overrides
  };
}

function confirmingState() {
  const state = beginJobCancellationConfirmation(
    { status: "idle" },
    { scope: SCOPE, jobRef: JOB_REF }
  );
  if (state.status !== "confirming") throw new Error("Expected confirmation.");
  return state;
}

function unconfirmedState(
  credentialRevision = SCOPE.credentialRevision
): Extract<JobCancellationState, { status: "unconfirmed" }> {
  return Object.freeze({
    status: "unconfirmed",
    actorRef: SCOPE.principalRef,
    apiOrigin: SCOPE.apiOrigin,
    credentialRevision,
    projectRef: SCOPE.projectRef,
    jobRef: JOB_REF,
    message: "The earlier outcome is unknown."
  });
}

function committedResult(
  httpStatus: 200 | 201 = 201,
  jobRef = JOB_REF
): Extract<JobCancellationResult, { status: "committed" }> {
  return {
    status: "committed",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
      actorRef: ACTOR_REF,
      cancelledAt: "2026-08-03T00:00:00Z",
      jobRef,
      operationRef: jobCancellationOperationRef(
        `job_cancellation:sha256:${"c".repeat(64)}`
      ),
      replayed: httpStatus === 200,
      requestFingerprint: FINGERPRINT,
      state: "cancelled" as const
    })
  };
}

function signedContext(
  input: Parameters<SignedRequestPreparer["put"]>[0],
  signature = "[signed]"
): SignedBodylessContext<"PUT"> {
  return {
    signedRequest: {
      method: "PUT",
      url: input.url,
      headers: {
        "Signature-Input": signature,
        Signature: signature
      }
    } as unknown as Rfc9421SignedRequest<"PUT", undefined>,
    renderSecrets: [input.credential.credentialId, JOB_REF]
  };
}

function requestPreparer() {
  let sequence = 0;
  return {
    get: vi.fn(),
    json: vi.fn(),
    put: vi.fn(async (input) => signedContext(input, `[signed-${++sequence}]`))
  } as unknown as SignedRequestPreparer & {
    put: ReturnType<typeof vi.fn<SignedRequestPreparer["put"]>>;
  };
}

function correlationPreparer(
  change: "method" | "url" | "body"
): ReturnType<typeof requestPreparer> {
  const actual = createSignedRequestPreparer({
    buildSigningMaterial: (input) => buildRfc9421SigningMaterial({
      ...input,
      ...(change === "method" ? { method: "GET" as const } : {}),
      ...(change === "url" ? { url: `${input.url}/changed` } : {}),
      ...(change === "body" ? { body: "{}" } : {})
    }),
    signSigningMaterial: signRfc9421SigningMaterial
  });
  const preparer = requestPreparer();
  preparer.put.mockImplementation((input) => actual.put(input));
  return preparer;
}

function setup(
  initial: JobCancellationState = confirmingState(),
  preparer = requestPreparer()
) {
  const controller = createJobCancellationController(initial);
  const runtime = createSignedRequestRuntime(() => "2026-08-03T00:00:00Z");
  const begin = vi.fn(runtime.begin);
  const release = vi.fn(runtime.release);
  const publishHandoff = vi.fn(runtime.publishHandoff);
  const publishSettlement = vi.fn(runtime.publishSettlement);
  const signedRequests = {
    begin,
    isCurrent: runtime.isCurrent,
    release,
    publishHandoff,
    publishSettlement
  } satisfies Pick<
    SignedRequestRuntime,
    "begin" | "isCurrent" | "release" | "publishHandoff" | "publishSettlement"
  >;
  const runJobCancellation = vi.fn<
    (request: SignedJobCancellationRequest) => Promise<JobCancellationResult>
  >(async () => committedResult());
  const armTabLocalRecovery = vi.fn();
  let currentContext = context();
  let currentCredential: ImportedSigningCredential | null = credential;
  let credentialRevision = SCOPE.credentialRevision;
  let currentApiClient = API_CLIENT;
  let usable = true;
  const coordinator = createJobCancellationCoordinator({
    controller,
    signedRequests,
    signedRequestPreparer: preparer,
    runJobCancellation,
    armTabLocalRecovery,
    readContext: () => currentContext,
    readCredentialAuthority: () => ({
      credential: currentCredential,
      credentialRevision
    }),
    readApiClient: () => currentApiClient,
    credentialIsUsable: (candidate, origin) =>
      usable && candidate !== null && !origin.startsWith("http://")
  });
  return {
    controller,
    runtime,
    begin,
    release,
    publishHandoff,
    publishSettlement,
    preparer,
    runJobCancellation,
    armTabLocalRecovery,
    coordinator,
    setContext: (value: JobCancellationContext) => { currentContext = value; },
    setCredential: (value: ImportedSigningCredential | null) => {
      currentCredential = value;
    },
    setCredentialRevision: (value: number) => { credentialRevision = value; },
    setApiClient: (value: typeof API_CLIENT) => { currentApiClient = value; },
    setUsable: (value: boolean) => { usable = value; }
  };
}

function confirm(test: ReturnType<typeof setup>) {
  const candidate = test.controller.read();
  if (candidate.status !== "confirming") throw new Error("Expected confirmation.");
  return test.coordinator.confirmExact(candidate);
}

function retry(test: ReturnType<typeof setup>) {
  const candidate = test.controller.read();
  if (candidate.status !== "unconfirmed") throw new Error("Expected recovery.");
  return test.coordinator.retryExact(candidate);
}

describe("Job-cancellation coordinator", () => {
  it("constructs without effects and exposes only cancellation commands", () => {
    const test = setup();
    expect(test.begin).not.toHaveBeenCalled();
    expect(test.controller.read().status).toBe("confirming");
    expect(Object.keys(test.coordinator)).toEqual(["confirmExact", "retryExact"]);
    expect(Object.isFrozen(test.coordinator)).toBe(true);
  });

  it("rejects stale confirmation and retry candidates as complete no-ops", () => {
    const initial = setup();
    const staleConfirmation = confirmingState();
    expect(initial.coordinator.confirmExact(staleConfirmation)).toBeUndefined();
    const recovery = setup(unconfirmedState());
    const staleRetry = unconfirmedState();
    expect(recovery.coordinator.retryExact(staleRetry)).toBeUndefined();
    expect(initial.preparer.put).not.toHaveBeenCalled();
    expect(recovery.preparer.put).not.toHaveBeenCalled();
    expect(initial.begin).not.toHaveBeenCalled();
    expect(recovery.begin).not.toHaveBeenCalled();
  });

  it("returns undefined for blocked exact confirmation and retry admission", () => {
    const blockedInitial = setup();
    blockedInitial.setContext(context({ selectedJob: undefined }));
    expect(confirm(blockedInitial)).toBeUndefined();

    const blockedRetry = setup(unconfirmedState());
    blockedRetry.setContext(context({ credentialImportOpen: true }));
    expect(retry(blockedRetry)).toBeUndefined();
    expect(blockedInitial.begin).not.toHaveBeenCalled();
    expect(blockedRetry.begin).not.toHaveBeenCalled();
  });

  it.each([
    ["origin", { apiOrigin: "https://other.example.test" }],
    ["actor", { actorRef: principalRef("principal:other") }],
    ["Project", { scope: {
      ...SCOPE,
      projectRef: projectRef("project:other")
    } }],
    ["credential import", { credentialImportOpen: true }],
    ["credential readiness", { credentialReady: false }]
  ] satisfies readonly [string, Partial<JobCancellationContext>][])(
    "blocks retry for changed %s authority without request allocation",
    (_name, change) => {
      const test = setup(unconfirmedState());
      test.setContext(context(change));
      expect(retry(test)).toBeUndefined();
      expect(test.begin).not.toHaveBeenCalled();
      expect(test.runtime.readHistory()).toEqual([]);
    }
  );

  it("admits an exact confirmation once and retains its Job target", async () => {
    const test = setup();
    const candidate = test.controller.read();
    if (candidate.status !== "confirming") throw new Error("Expected confirmation.");
    const operation = test.coordinator.confirmExact(candidate);
    expect(operation).toBeInstanceOf(Promise);
    expect(test.coordinator.confirmExact(candidate)).toBeUndefined();
    expect(await operation).toMatchObject({
      kind: "mark-job-cancelled",
      jobRef: JOB_REF
    });
    expect(test.preparer.put).toHaveBeenCalledOnce();
    expect(test.preparer.put).toHaveBeenCalledWith({
      credential,
      url: `${API_CLIENT.origin}/v1/jobs/${JOB_REF}/cancellation`,
      expectedApiOrigin: API_CLIENT.origin,
      scopeSecrets: [JOB_REF]
    });
    expect(test.runJobCancellation).toHaveBeenCalledWith({
      signedRequest: expect.objectContaining({
        method: "PUT",
        url: `${API_CLIENT.origin}/v1/jobs/${JOB_REF}/cancellation`
      }),
      expectedApiOrigin: API_CLIENT.origin,
      expectedActorRef: ACTOR_REF,
      signal: expect.any(AbortSignal)
    });
    expect(test.runJobCancellation.mock.calls[0]![0].signedRequest)
      .not.toHaveProperty("body");
  });

  it("rebinds only retry credential revision while retaining its target", async () => {
    const retryScope = Object.freeze({ ...SCOPE, credentialRevision: 2 });
    const test = setup(unconfirmedState(1));
    test.setContext(context({ scope: retryScope }));
    test.setCredentialRevision(2);
    const operation = retry(test);
    if (operation === undefined) throw new Error("Expected retry admission.");
    const preparing = test.controller.read();
    expect(preparing).toMatchObject({
      status: "preparing",
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: JOB_REF,
      credentialRevision: 2,
      resume: "unconfirmed"
    });
    await operation;
  });

  it.each([
    ["API origin", (test: ReturnType<typeof setup>) =>
      test.setApiClient(createApiClient({ nmrApiOrigin: "https://other.example.test" }))],
    ["missing credential", (test: ReturnType<typeof setup>) =>
      test.setCredential(null)],
    ["unusable credential", (test: ReturnType<typeof setup>) =>
      test.setUsable(false)],
    ["actor", (test: ReturnType<typeof setup>) =>
      test.setCredential({ ...credential, principalRef: principalRef("principal:other") })],
    ["credential revision", (test: ReturnType<typeof setup>) =>
      test.setCredentialRevision(2)]
  ])("reports immediate %s drift without allocating a request", async (_name, change) => {
    const test = setup();
    change(test);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected semantic preparation.");
    expect(await operation).toEqual({ kind: "none" });
    expect(test.begin).not.toHaveBeenCalled();
    expect(test.publishHandoff).not.toHaveBeenCalled();
    expect(test.runJobCancellation).not.toHaveBeenCalled();
    expect(test.controller.read().status).toBe("invalid");
  });

  it.each(["method", "url", "body"] as const)(
    "rejects signed-request %s drift before handoff",
    async (change) => {
      const test = setup(confirmingState(), correlationPreparer(change));
      const operation = confirm(test);
      if (operation === undefined) throw new Error("Expected confirmation.");
      await operation;
      expect(test.controller.read().status).toBe("invalid");
      expect(test.publishHandoff).not.toHaveBeenCalled();
      expect(test.armTabLocalRecovery).not.toHaveBeenCalled();
      expect(test.runJobCancellation).not.toHaveBeenCalled();
      expect(test.release).toHaveBeenCalledOnce();
    }
  );

  it("keeps signer exceptions private and preserves retry uncertainty", async () => {
    const preparer = requestPreparer();
    preparer.put.mockRejectedValue(new Error("private-key-detail"));
    const initial = setup(confirmingState(), preparer);
    await confirm(initial);
    expect(initial.controller.read()).toMatchObject({
      status: "invalid",
      message: "Cancellation could not be prepared. No request was sent."
    });

    const retryTest = setup(unconfirmedState(), preparer);
    await retry(retryTest);
    expect(retryTest.controller.read()).toMatchObject({
      status: "unconfirmed",
      message: "The earlier cancellation remains unconfirmed; its retry could not be prepared."
    });
    expect(JSON.stringify(retryTest.controller.read())).not.toContain(
      "private-key-detail"
    );
  });

  it("cancels deferred signing without handoff evidence and releases once", async () => {
    const signing = deferred<SignedBodylessContext<"PUT">>();
    const preparer = requestPreparer();
    preparer.put.mockImplementation(() => signing.promise);
    const test = setup(confirmingState(), preparer);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    const preparing = test.controller.read();
    if (preparing.status !== "preparing") throw new Error("Expected preparing.");
    test.runtime.cancel("job-cancellation");
    test.controller.cancelPreparation(preparing);
    signing.resolve(signedContext(preparer.put.mock.calls[0]![0]));
    expect(await operation).toEqual({ kind: "none" });
    expect(test.publishHandoff).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(test.release).toHaveBeenCalledOnce();
  });

  it.each([
    ["credential object", (test: ReturnType<typeof setup>) =>
      test.setCredential({ ...credential })],
    ["credential usability", (test: ReturnType<typeof setup>) =>
      test.setUsable(false)],
    ["credential revision", (test: ReturnType<typeof setup>) =>
      test.setCredentialRevision(2)],
    ["credential import", (test: ReturnType<typeof setup>) =>
      test.setContext(context({ credentialImportOpen: true }))],
    ["actor", (test: ReturnType<typeof setup>) =>
      test.setContext(context({ actorRef: principalRef("principal:other") }))],
    ["API origin", (test: ReturnType<typeof setup>) =>
      test.setApiClient(createApiClient({ nmrApiOrigin: "https://other.example.test" }))],
    ["Project", (test: ReturnType<typeof setup>) =>
      test.setContext(context({ scope: {
        ...SCOPE,
        projectRef: projectRef("project:other")
      } }))]
  ])("revalidates %s authority before handoff", async (_name, change) => {
    const signing = deferred<SignedBodylessContext<"PUT">>();
    const preparer = requestPreparer();
    preparer.put.mockImplementation(() => signing.promise);
    const test = setup(confirmingState(), preparer);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    change(test);
    signing.resolve(signedContext(preparer.put.mock.calls[0]![0]));
    await operation;
    expect(test.runJobCancellation).not.toHaveBeenCalled();
    expect(test.controller.read().status).toBe("invalid");
  });

  it("keeps the prepared Job authoritative after selection changes", async () => {
    const signing = deferred<SignedBodylessContext<"PUT">>();
    const preparer = requestPreparer();
    preparer.put.mockImplementation(() => signing.promise);
    const test = setup(confirmingState(), preparer);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    test.setContext(context({ selectedJob: selectJobSnapshot(SCOPE, {
      ...SELECTED!.snapshot,
      jobRef: OTHER_JOB_REF
    }) }));
    signing.resolve(signedContext(preparer.put.mock.calls[0]![0]));
    const consequence = await operation;
    expect(test.runJobCancellation.mock.calls[0]![0].signedRequest.url)
      .toBe(`${API_CLIENT.origin}/v1/jobs/${JOB_REF}/cancellation`);
    expect(consequence).toMatchObject({ jobRef: JOB_REF });
  });

  it("orders semantic handoff, evidence, recovery arm, then runner entry", async () => {
    const test = setup();
    const order: string[] = [];
    test.controller.subscribe(() => {
      if (test.controller.read().status === "running") order.push("semantic");
    });
    test.publishHandoff.mockImplementation((snapshot, request) => {
      order.push("evidence");
      return test.runtime.publishHandoff(snapshot, request);
    });
    test.armTabLocalRecovery.mockImplementation(() => { order.push("arm"); });
    test.runJobCancellation.mockImplementation(async () => {
      order.push("runner");
      return committedResult();
    });
    await confirm(test);
    expect(order.slice(0, 4)).toEqual([
      "semantic", "evidence", "arm", "runner"
    ]);
  });

  it("does not arm or invoke the runner when evidence handoff is stale", async () => {
    const test = setup();
    test.publishHandoff.mockImplementation((snapshot, request) => {
      test.runtime.cancel("job-cancellation");
      test.controller.resetForContext();
      return test.runtime.publishHandoff(snapshot, request);
    });
    expect(await confirm(test)).toEqual({ kind: "none" });
    expect(test.armTabLocalRecovery).not.toHaveBeenCalled();
    expect(test.runJobCancellation).not.toHaveBeenCalled();
    expect(test.release).toHaveBeenCalledOnce();
  });

  it.each([201, 200] as const)(
    "settles committed HTTP %i on the same evidence entry",
    async (httpStatus) => {
      const test = setup();
      const result = committedResult(httpStatus);
      test.runJobCancellation.mockResolvedValue(result);
      const consequence = await confirm(test);
      expect(test.controller.read()).toMatchObject({
        status: "committed",
        httpStatus,
        response: result.response
      });
      expect(consequence).toEqual({
        kind: "mark-job-cancelled",
        scope: SCOPE,
        jobRef: result.response.jobRef
      });
      expect(Object.isFrozen(consequence)).toBe(true);
      expect(test.runtime.readHistory()).toHaveLength(1);
      expect(test.runtime.readHistory()[0]!.snapshot.outcome).toEqual({
        kind: "response",
        status: httpStatus
      });
      expect(test.release).toHaveBeenCalledOnce();
    }
  );

  it("keeps initial rejection definitive and retry rejection uncertain", async () => {
    const rejected: JobCancellationResult = {
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      problem: { type: "about:blank", title: "Denied", status: 403 },
      problemSource: "problem-json"
    };
    const initial = setup();
    initial.runJobCancellation.mockResolvedValue(rejected);
    expect(await confirm(initial)).toEqual({ kind: "none" });
    expect(initial.controller.read().status).toBe("rejected");

    const retryTest = setup(unconfirmedState());
    retryTest.runJobCancellation.mockResolvedValue(rejected);
    expect(await retry(retryTest)).toEqual({ kind: "none" });
    expect(retryTest.controller.read()).toMatchObject({
      status: "unconfirmed",
      message: expect.stringContaining("earlier cancellation remains unconfirmed")
    });
  });

  it.each([
    { status: "unconfirmed", cause: "timeout", message: "Timed out." },
    { status: "unconfirmed", cause: "network-error", message: "Network." },
    { status: "unconfirmed", cause: "response-too-large", httpStatus: 200, message: "Large." },
    { status: "unconfirmed", cause: "malformed-success", httpStatus: 201, message: "Malformed." },
    {
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 500,
      message: "Unknown.",
      problem: { type: "about:blank", title: "Failure", status: 500 },
      problemSource: "problem-json"
    }
  ] satisfies JobCancellationResult[])(
    "keeps returned $cause outcomes unconfirmed",
    async (result) => {
      const test = setup();
      test.runJobCancellation.mockResolvedValue(result);
      expect(await confirm(test)).toEqual({ kind: "none" });
      expect(test.controller.read().status).toBe("unconfirmed");
    }
  );

  it("maps only a runner throw to safe port uncertainty", async () => {
    const test = setup();
    test.runJobCancellation.mockRejectedValue(new Error("private transport"));
    expect(await confirm(test)).toEqual({ kind: "none" });
    expect(test.controller.read().status).toBe("unconfirmed");
    const evidence = JSON.stringify(test.runtime.readHistory());
    expect(evidence).toContain("port-failure");
    expect(evidence).not.toContain("private transport");
  });

  it.each(["stop-waiting", "context-reset"] as const)(
    "suppresses a late runner result after %s",
    async (interruption) => {
      const result = deferred<JobCancellationResult>();
      const test = setup();
      test.runJobCancellation.mockImplementation(() => result.promise);
      const operation = confirm(test);
      if (operation === undefined) throw new Error("Expected confirmation.");
      await vi.waitFor(() => expect(test.runJobCancellation).toHaveBeenCalled());
      const running = test.controller.read();
      if (running.status !== "running") throw new Error("Expected running.");
      test.runtime.cancel("job-cancellation");
      if (interruption === "stop-waiting") {
        test.controller.stopWaiting(running);
      } else {
        test.controller.resetForContext();
      }
      result.resolve(committedResult());
      expect(await operation).toEqual({ kind: "none" });
      expect(test.controller.read().status).toBe("unconfirmed");
      expect(test.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
        kind: "client",
        cause: "stopped-waiting"
      });
    }
  );

  it("suppresses a late runner rejection after stop-waiting", async () => {
    const result = deferred<JobCancellationResult>();
    const test = setup();
    test.runJobCancellation.mockImplementation(() => result.promise);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    await vi.waitFor(() => expect(test.runJobCancellation).toHaveBeenCalled());
    const running = test.controller.read();
    if (running.status !== "running") throw new Error("Expected running.");
    test.runtime.cancel("job-cancellation");
    test.controller.stopWaiting(running);
    result.reject(new Error("private late rejection"));
    expect(await operation).toEqual({ kind: "none" });
    expect(test.controller.read().status).toBe("unconfirmed");
    expect(JSON.stringify(test.runtime.readHistory()))
      .not.toContain("private late rejection");
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      kind: "client",
      cause: "stopped-waiting"
    });
    expect(test.release).toHaveBeenCalledOnce();
  });

  it("does not let cancellation overwrite settled evidence", async () => {
    const test = setup();
    await confirm(test);
    const settled = test.runtime.readHistory()[0]!.snapshot;
    test.runtime.cancel("job-cancellation");
    expect(test.runtime.readHistory()[0]!.snapshot).toBe(settled);
  });

  it("releases stale work once without clearing a newer request", async () => {
    const signing = deferred<SignedBodylessContext<"PUT">>();
    const preparer = requestPreparer();
    preparer.put.mockImplementation(() => signing.promise);
    const test = setup(confirmingState(), preparer);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    const newer = test.runtime.begin("job-cancellation");
    signing.resolve(signedContext(preparer.put.mock.calls[0]![0]));
    await operation;
    expect(test.release).toHaveBeenCalledOnce();
    expect(test.runtime.isCurrent(newer)).toBe(true);
  });

  it("uses a fresh signed request and evidence entry for exact retry", async () => {
    const test = setup();
    test.runJobCancellation
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "Unknown."
      })
      .mockResolvedValueOnce(committedResult(200));
    await confirm(test);
    await retry(test);
    expect(test.preparer.put).toHaveBeenCalledTimes(2);
    expect(test.runJobCancellation.mock.calls[0]![0].signedRequest.headers)
      .not.toEqual(test.runJobCancellation.mock.calls[1]![0].signedRequest.headers);
    expect(test.runtime.readHistory()).toHaveLength(2);
  });
});
