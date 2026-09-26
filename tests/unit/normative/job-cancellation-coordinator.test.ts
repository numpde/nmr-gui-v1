import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-cancellation";
import {
  buildJobCancellationUrl,
  type JobCancellationResult,
  type SignedJobCancellationRequest
} from "../../../src/api/job-cancellation";
import { requireJobRef } from "../../../src/api/job-ref";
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
  type JobCancellationContext
} from "../../../src/features/workspace/job-cancellation-controller";
import type { JobCancellationState } from "../../../src/features/workspace/job-cancellation-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import {
  createSignedRequestPreparer,
  type SignedRequestPreparer
} from "../../../src/features/workspace/signed-request-preparation";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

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
const EXPECTED_JOB = jobSnapshot({
  submitterRef: principalRef("principal:user:submitter"),
  jobRef: JOB_REF,
  projectRef: SCOPE.projectRef,
  state: "open"
});
const SELECTED = selectJobSnapshot(SCOPE, EXPECTED_JOB);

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
    credentialImportRunning: false,
    ...overrides
  };
}

function confirmingState() {
  const state = beginJobCancellationConfirmation(
    { status: "idle" },
    { scope: SCOPE, expectedJob: EXPECTED_JOB, jobRef: JOB_REF }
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
    expectedJob: EXPECTED_JOB,
    apiOrigin: SCOPE.apiOrigin,
    credentialRevision,
    projectRef: SCOPE.projectRef,
    jobRef: JOB_REF,
    message: "The earlier outcome is unknown."
  });
}

function committedResult(
  jobRef = JOB_REF
): Extract<JobCancellationResult, { status: "committed" }> {
  return {
    status: "committed",
    httpStatus: 200,
    response: Object.freeze({
      schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
      job: jobSnapshot({
        ...EXPECTED_JOB,
        jobRef,
        state: "cancelled"
      })
    })
  };
}

function signedContext(
  input: Parameters<SignedRequestPreparer["put"]>[0],
  signature = "[signed]"
): Rfc9421SignedRequest<"PUT", undefined> {
  return {
    method: "PUT",
    url: input.url,
    headers: {
      "Signature-Input": signature,
      Signature: signature
    },
  } as unknown as Rfc9421SignedRequest<"PUT", undefined>;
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
  const begin = vi.fn(() => runtime.begin("job-cancellation"));
  const commandEvents: string[] = [];
  const cancelCurrent = vi.fn(() => {
    commandEvents.push("cancel-request");
    runtime.cancel("job-cancellation");
  });
  const release = vi.fn(runtime.release);
  const publishHandoff = vi.fn(runtime.publishHandoff);
  const publishSettlement = vi.fn(runtime.publishSettlement);
  const signedRequests = {
    begin,
    cancelCurrent,
    isCurrent: runtime.isCurrent,
    release,
    publishHandoff,
    publishSettlement
  };
  const runJobCancellation = vi.fn<
    (request: SignedJobCancellationRequest) => Promise<JobCancellationResult>
  >(async () => committedResult());
  const armTabLocalRecovery = vi.fn();
  const reportDefinitiveFailure = vi.fn();
  let currentContext = context();
  let currentCredential: ImportedSigningCredential | null = credential;
  let credentialRevision = SCOPE.credentialRevision;
  let currentApiClient = API_CLIENT;
  let currentJobList: JobListState = { status: "idle" };
  let usable = true;
  const acceptObservedCancellation = vi.fn(
    controller.acceptObservedCancellation
  );
  const reconcileStopped = vi.fn(controller.reconcileStopped);
  const coordinator = createJobCancellationCoordinator({
    controller: {
      read: controller.read,
      begin: controller.begin,
      prepare: controller.prepare,
      prepareRetry: controller.prepareRetry,
      dismissConfirmation: controller.dismissConfirmation,
      recordPreparationFailure: controller.recordPreparationFailure,
      cancelPreparation: (candidate) => {
        commandEvents.push("cancel-preparation");
        return controller.cancelPreparation(candidate);
      },
      admitPrepared: controller.admitPrepared,
      recordHandoff: controller.recordHandoff,
      recordResult: controller.recordResult,
      recordPortFailure: controller.recordPortFailure,
      stopWaiting: (candidate) => {
        commandEvents.push("stop-waiting");
        return controller.stopWaiting(candidate);
      },
      stopTracking: controller.stopTracking,
      acceptObservedCancellation,
      resumeTracking: controller.resumeTracking,
      discardRecovery: controller.discardRecovery,
      reconcileStopped
    },
    signedRequests,
    signedRequestPreparer: { sign: preparer.put },
    runJobCancellation,
    armTabLocalRecovery,
    reportDefinitiveFailure,
    readContext: () => currentContext,
    readJobList: () => currentJobList,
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
    cancelCurrent,
    commandEvents,
    release,
    publishHandoff,
    publishSettlement,
    preparer,
    runJobCancellation,
    armTabLocalRecovery,
    reportDefinitiveFailure,
    acceptObservedCancellation,
    reconcileStopped,
    coordinator,
    setContext: (value: JobCancellationContext) => { currentContext = value; },
    setCredential: (value: ImportedSigningCredential | null) => {
      currentCredential = value;
    },
    setCredentialRevision: (value: number) => { credentialRevision = value; },
    setApiClient: (value: typeof API_CLIENT) => { currentApiClient = value; },
    setJobList: (value: JobListState) => { currentJobList = value; },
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
    expect(Object.keys(test.coordinator)).toEqual([
      "begin",
      "keep",
      "confirmExact",
      "retryExact",
      "cancelPreparation",
      "stopWaiting",
      "pause",
      "acceptObserved",
      "resume",
      "discard",
      "reconcileStopped"
    ]);
    expect(Object.isFrozen(test.coordinator)).toBe(true);
  });

  it("owns confirmation and recovery commands through exact controller candidates", () => {
    const confirming = confirmingState();
    if (confirming.status !== "confirming") {
      throw new Error("Expected confirmation intent.");
    }
    const test = setup({ status: "idle" });
    expect(test.coordinator.begin({
      kind: "job-cancellation",
      ...confirming.intent
    })).toBe(true);
    const admitted = test.controller.read();
    if (admitted.status !== "confirming") throw new Error("Expected confirmation.");
    expect(test.coordinator.keep(admitted)).toBe(true);
    expect(test.controller.read()).toEqual({ status: "idle" });
    expect(test.coordinator.keep(admitted)).toBe(false);

    const recovery = setup(unconfirmedState());
    const unconfirmed = recovery.controller.read();
    if (unconfirmed.status !== "unconfirmed") {
      throw new Error("Expected unconfirmed cancellation.");
    }
    expect(recovery.coordinator.pause(unconfirmed)).toBe(true);
    const paused = recovery.controller.read();
    if (paused.status !== "not-tracked") throw new Error("Expected paused recovery.");
    expect(recovery.coordinator.resume(paused)).toBe(true);
    const resumed = recovery.controller.read();
    if (resumed.status !== "unconfirmed") throw new Error("Expected resumed recovery.");
    expect(recovery.coordinator.pause(resumed)).toBe(true);
    const discarded = recovery.controller.read();
    if (discarded.status !== "not-tracked") throw new Error("Expected paused recovery.");
    expect(recovery.coordinator.discard(discarded)).toBe(true);
    expect(recovery.controller.read()).toEqual({ status: "idle" });
  });

  it("reads live context and Job-list authority for observation commands", () => {
    const test = setup(unconfirmedState());
    const candidate = test.controller.read();
    if (candidate.status !== "unconfirmed") {
      throw new Error("Expected unconfirmed cancellation.");
    }
    const liveContext = context({ credentialReady: false });
    const liveJobList: JobListState = { status: "idle" };
    test.setContext(liveContext);
    test.setJobList(liveJobList);

    expect(test.coordinator.acceptObserved(candidate)).toBe(false);
    expect(test.acceptObservedCancellation).toHaveBeenCalledWith(
      candidate,
      liveContext,
      liveJobList
    );
    test.coordinator.reconcileStopped();
    expect(test.reconcileStopped).toHaveBeenCalledWith(
      liveContext,
      liveJobList
    );
  });

  it("does not cancel a request for stale preparing or running candidates", () => {
    const preparingTest = setup();
    const preparing = preparingTest.controller.prepare(context());
    if (preparing === undefined) throw new Error("Expected preparing cancellation.");
    expect(preparingTest.coordinator.cancelPreparation({ ...preparing }))
      .toBe(false);
    expect(preparingTest.cancelCurrent).not.toHaveBeenCalled();
    expect(preparingTest.controller.read()).toBe(preparing);

    const runningTest = setup();
    const admitted = runningTest.controller.prepare(context());
    if (admitted === undefined) throw new Error("Expected preparing cancellation.");
    const running = runningTest.controller.recordHandoff(admitted);
    if (running === undefined) throw new Error("Expected running cancellation.");
    expect(runningTest.coordinator.stopWaiting({ ...running })).toBe(false);
    expect(runningTest.cancelCurrent).not.toHaveBeenCalled();
    expect(runningTest.controller.read()).toBe(running);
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
    blockedRetry.setContext(context({ credentialImportRunning: true }));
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
    ["credential import", { credentialImportRunning: true }],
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
      kind: "merge-job-snapshot",
      scope: SCOPE,
      snapshot: { jobRef: JOB_REF, state: "cancelled" }
    });
    expect(test.preparer.put).toHaveBeenCalledOnce();
    expect(test.preparer.put).toHaveBeenCalledWith({
      credential,
      url: `${API_CLIENT.origin}/v1/jobs/${JOB_REF}/cancellation`,
      expectedApiOrigin: API_CLIENT.origin
    });
    expect(test.runJobCancellation).toHaveBeenCalledWith({
      signedRequest: expect.objectContaining({
        method: "PUT",
        url: `${API_CLIENT.origin}/v1/jobs/${JOB_REF}/cancellation`
      }),
      expectedApiOrigin: API_CLIENT.origin,
      expectedJob: EXPECTED_JOB,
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

  it("admits preparation cancellation before cancelling deferred signing", async () => {
    const signing = deferred<Rfc9421SignedRequest<"PUT", undefined>>();
    const preparer = requestPreparer();
    preparer.put.mockImplementation(() => signing.promise);
    const test = setup(confirmingState(), preparer);
    const operation = confirm(test);
    if (operation === undefined) throw new Error("Expected confirmation.");
    const preparing = test.controller.read();
    if (preparing.status !== "preparing") throw new Error("Expected preparing.");
    expect(test.coordinator.cancelPreparation(preparing)).toBe(true);
    expect(test.commandEvents).toEqual([
      "cancel-preparation",
      "cancel-request"
    ]);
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
      test.setContext(context({ credentialImportRunning: true }))],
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
    const signing = deferred<Rfc9421SignedRequest<"PUT", undefined>>();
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
    const signing = deferred<Rfc9421SignedRequest<"PUT", undefined>>();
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
    expect(consequence).toMatchObject({
      kind: "merge-job-snapshot",
      snapshot: { jobRef: JOB_REF }
    });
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

  it("settles committed HTTP 200 with the authoritative Job snapshot", async () => {
    const test = setup();
    const result = committedResult();
    test.runJobCancellation.mockResolvedValue(result);
    const consequence = await confirm(test);
    expect(test.controller.read()).toMatchObject({
      status: "committed",
      httpStatus: 200,
      response: result.response
    });
    expect(consequence).toEqual({
      kind: "merge-job-snapshot",
      scope: SCOPE,
      snapshot: result.response.job
    });
    expect(Object.isFrozen(consequence)).toBe(true);
    expect(test.runtime.readHistory()).toHaveLength(1);
    expect(test.runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "response",
      status: 200
    });
    expect(test.release).toHaveBeenCalledOnce();
  });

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
    expect(initial.reportDefinitiveFailure).toHaveBeenCalledOnce();

    const retryTest = setup(unconfirmedState());
    retryTest.runJobCancellation.mockResolvedValue(rejected);
    expect(await retry(retryTest)).toEqual({ kind: "none" });
    expect(retryTest.controller.read()).toMatchObject({
      status: "unconfirmed",
      message: expect.stringContaining("earlier cancellation remains unconfirmed")
    });
    expect(retryTest.reportDefinitiveFailure).not.toHaveBeenCalled();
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
    "commits %s before suppressing a late runner result",
    async (interruption) => {
      const result = deferred<JobCancellationResult>();
      const test = setup();
      test.runJobCancellation.mockImplementation(() => result.promise);
      const operation = confirm(test);
      if (operation === undefined) throw new Error("Expected confirmation.");
      await vi.waitFor(() => expect(test.runJobCancellation).toHaveBeenCalled());
      const running = test.controller.read();
      if (running.status !== "running") throw new Error("Expected running.");
      if (interruption === "stop-waiting") {
        expect(test.coordinator.stopWaiting(running)).toBe(true);
        expect(test.commandEvents).toEqual([
          "stop-waiting",
          "cancel-request"
        ]);
      } else {
        test.runtime.cancel("job-cancellation");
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
    expect(test.coordinator.stopWaiting(running)).toBe(true);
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
    const signing = deferred<Rfc9421SignedRequest<"PUT", undefined>>();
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

  it("does not let an old release clear the retry started after stop-waiting", async () => {
    const initialResult = deferred<JobCancellationResult>();
    const retrySigning = deferred<Rfc9421SignedRequest<"PUT", undefined>>();
    const preparer = requestPreparer();
    preparer.put
      .mockResolvedValueOnce(signedContext({
        credential,
        url: buildJobCancellationUrl(API_CLIENT, JOB_REF),
        expectedApiOrigin: API_CLIENT.origin
      }))
      .mockImplementationOnce(() => retrySigning.promise);
    const test = setup(confirmingState(), preparer);
    test.runJobCancellation.mockImplementationOnce(() => initialResult.promise);

    const initialOperation = confirm(test);
    if (initialOperation === undefined) throw new Error("Expected confirmation.");
    await vi.waitFor(() => expect(test.runJobCancellation).toHaveBeenCalledOnce());
    const running = test.controller.read();
    if (running.status !== "running") throw new Error("Expected running cancellation.");
    expect(test.coordinator.stopWaiting(running)).toBe(true);

    const retryOperation = retry(test);
    if (retryOperation === undefined) throw new Error("Expected retry.");
    const retryRequest = test.begin.mock.results[1]?.value;
    if (retryRequest === undefined) throw new Error("Expected retry request.");

    initialResult.resolve(committedResult());
    expect(await initialOperation).toEqual({ kind: "none" });
    expect(test.runtime.isCurrent(retryRequest)).toBe(true);

    retrySigning.resolve(signedContext(preparer.put.mock.calls[1]![0]));
    await retryOperation;
  });

  it("uses a fresh signed request and evidence entry for exact retry", async () => {
    const test = setup();
    test.runJobCancellation
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "Unknown."
      })
      .mockResolvedValueOnce(committedResult());
    await confirm(test);
    await retry(test);
    expect(test.preparer.put).toHaveBeenCalledTimes(2);
    expect(test.runJobCancellation.mock.calls[0]![0].signedRequest.headers)
      .not.toEqual(test.runJobCancellation.mock.calls[1]![0].signedRequest.headers);
    expect(test.runtime.readHistory()).toHaveLength(2);
  });
});
