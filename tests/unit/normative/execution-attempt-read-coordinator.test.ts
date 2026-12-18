import type { ExecutionAttemptListItem } from "../../../src/api/job-execution-attempt-list";
import { executionAttemptRef, providerRef } from "../helpers/public-api-refs";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS
} from "../../../src/api/job-execution-attempt-list";
import {
  buildJobExecutionAttemptListUrl,
  type JobExecutionAttemptListResult
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import {
  createExecutionAttemptReadCoordinator,
  type ExecutionAttemptReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/execution-attempt-read-coordinator";
import type {
  AdmittedSigningCredential
} from "../../../src/features/workspace/credential-session-controller";
import {
  createExecutionAttemptController
} from "../../../src/features/workspace/execution-attempt-controller";
import type {
  ExecutionAttemptListState
} from "../../../src/features/workspace/execution-attempt-list-state";
import type {
  JobRequestScope
} from "../../../src/features/workspace/job-request-scope";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  testExecutionAttemptListCursor
} from "../helpers/list-cursor-token";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const SCOPE = {
  apiOrigin: API_ORIGIN,
  credentialRevision: 4,
  principalRef: principalRef("principal:operator"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job", "job:one")
} satisfies JobRequestScope;
const CURSOR = testExecutionAttemptListCursor("page-two");

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: principalRef(imported.principalRef)
  });
});

function successResult(
  nextCursor: typeof CURSOR | null = null
): Extract<JobExecutionAttemptListResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      attempts: Object.freeze([]),
      nextCursor
    }
  };
}

function signedGet(
  url: string
): Rfc9421SignedRequest<"GET", undefined> {
  return {
    method: "GET",
    url,
    headers: {}
  } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function successState(
  nextCursor: typeof CURSOR | null
): ExecutionAttemptListState {
  return {
    status: "success",
    ...SCOPE,
    attempts: Object.freeze([]),
    cursorHistory: Object.freeze([]),
    nextCursor
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function waitUntil(
  predicate: () => boolean,
  message: string
): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(message);
}

type Runner = ExecutionAttemptReadCoordinatorPorts["runJobExecutionAttemptList"];

type HarnessOptions = Readonly<{
  credential?: AdmittedSigningCredential | null;
  scope?: JobRequestScope | null;
  apiOrigin?: string;
  usable?: boolean;
  initialState?: ExecutionAttemptListState;
  runnerResult?: JobExecutionAttemptListResult;
  runner?: Runner;
  signError?: Error;
  completeReadThrowsOnce?: boolean;
}>;

function createHarness(options: HarnessOptions = {}) {
  const selectedTarget = jobSelectionTarget(SCOPE, SCOPE.jobRef);
  const onUpdateEvent = vi.fn();
  const controller = createExecutionAttemptController(options.initialState);
  const runtime = createSignedRequestRuntime();
  const apiClient = createApiClient({
    nmrApiOrigin: options.apiOrigin ?? API_ORIGIN
  });
  const order: string[] = [];
  const realBeginRead = controller.beginRead;
  const realCompleteRead = controller.completeRead;
  let completionCalls = 0;

  const beginRead = vi.fn((
    scope: Parameters<typeof realBeginRead>[0],
    target: Parameters<typeof realBeginRead>[1]
  ) => {
    order.push("semantic");
    return realBeginRead(scope, target);
  });
  const completeRead = vi.fn((...args: Parameters<typeof realCompleteRead>) => {
    completionCalls += 1;
    if (options.completeReadThrowsOnce === true && completionCalls === 1) {
      throw new Error("private response-processing failure");
    }
    return realCompleteRead(...args);
  });
  const begin = vi.fn(() => {
    order.push("request");
    return runtime.begin("execution-attempt-list");
  });
  const executeRead = vi.fn((
    readOptions: Parameters<
      ExecutionAttemptReadCoordinatorPorts["requests"]["executeRead"]
    >[0]
  ) => runtime.executeRead(readOptions).then(() => { order.push("read-settled"); }));
  const sign = vi.fn(async (
    input: Parameters<
      ExecutionAttemptReadCoordinatorPorts["signedRequestPreparer"]["sign"]
    >[0]
  ) => {
    if (options.signError !== undefined) throw options.signError;
    return signedGet(input.url);
  });
  const runJobExecutionAttemptList = vi.fn(async (
    request: Parameters<Runner>[0]
  ): Promise<JobExecutionAttemptListResult> => {
    if (options.runner !== undefined) return options.runner(request);
    return options.runnerResult ?? successResult();
  });

  const ports = {
    controller: {
      read: controller.read,
      beginRead,
      ownsRead: controller.ownsRead,
      completeRead
    },
    requests: {
      begin,
      executeRead
    },
    signedRequestPreparer: {
      sign
    },
    runJobExecutionAttemptList,
    readCredential: () =>
      options.credential === undefined ? credential : options.credential,
    readCurrentJobScope: () =>
      options.scope === null ? undefined : options.scope ?? SCOPE,
    readApiClient: () => apiClient,
    readSelectedJobTarget: () => selectedTarget,
    onUpdateEvent,
    credentialIsUsable: (
      current: AdmittedSigningCredential | null,
      origin: string
    ) =>
      options.usable !== false &&
      current !== null &&
      origin.startsWith("https://")
  } satisfies ExecutionAttemptReadCoordinatorPorts;

  return {
    coordinator: createExecutionAttemptReadCoordinator(ports),
    onUpdateEvent,
    selectedTarget,
    controller,
    runtime,
    order,
    beginRead,
    completeRead,
    begin,
    executeRead,
    sign,
    runJobExecutionAttemptList
  };
}

const refreshedAttempt: ExecutionAttemptListItem = {
  executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"1".repeat(64)}`),
  providerRef: providerRef("provider:one"), state: "in_progress",
  providerCondition: null,
  startedAt: "2026-07-30T10:00:00Z", updatedAt: "2026-07-30T10:02:00Z"
};

describe("ExecutionAttempt read coordinator", () => {
  it.each(["repeated page", "timeout"])("keeps the previous list after a second-page %s and accepts a fresh retry", async failure => {
    const previous = { ...refreshedAttempt, executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"2".repeat(64)}`) };
    const saved = testExecutionAttemptListCursor("previous");
    const page = (item: ExecutionAttemptListItem, nextCursor: typeof CURSOR | null) =>
      ({ ...successResult(), response: { attempts: [item], nextCursor } });
    const runner = vi.fn<Runner>()
      .mockResolvedValueOnce(page(refreshedAttempt, CURSOR))
      .mockResolvedValueOnce(failure === "timeout"
        ? { status: "timeout", message: `Timed out loading ${CURSOR}` }
        : page(refreshedAttempt, null))
      .mockResolvedValueOnce(page(refreshedAttempt, CURSOR))
      .mockResolvedValueOnce(page(previous, null));
    const h = createHarness({
      initialState: { ...SCOPE, status: "success", attempts: [previous], cursorHistory: [saved], nextCursor: null },
      runner
    });

    await h.coordinator.refresh();
    expect(h.controller.read()).toMatchObject({
      status: "error", attempts: [previous], cursorHistory: [saved],
      message: expect.stringContaining(failure === "timeout" ? "Timed out" : "repeated list data")
    });
    expect(JSON.stringify(h.controller.read())).not.toContain(CURSOR);
    expect(h.onUpdateEvent).not.toHaveBeenCalled();

    await h.coordinator.refresh();
    expect(h.controller.read()).toMatchObject({
      status: "success", attempts: [refreshedAttempt, previous], cursorHistory: [CURSOR], nextCursor: null
    });
    expect(runner).toHaveBeenCalledTimes(4);
    expect(h.onUpdateEvent).toHaveBeenCalledOnce();
  });

  it("emits one changed-refresh event after settlement, with the original selection", async () => {
    const response = { ...successResult(), response: { ...successResult().response, attempts: [refreshedAttempt] } };
    const h = createHarness({ runnerResult: response });
    h.onUpdateEvent.mockImplementation(() => {
      expect(h.controller.read().status).toBe("success");
      expect(h.order.at(-1)).toBe("read-settled");
    });
    await h.coordinator.refresh();
    expect(h.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "attempts-changed", target: h.selectedTarget });
    await h.coordinator.refresh();
    expect(h.onUpdateEvent).toHaveBeenCalledOnce();
  });

  it("does not emit for failed, stale, empty, or continuation reads", async () => {
    const empty = createHarness();
    await empty.coordinator.refresh();
    expect(empty.onUpdateEvent).not.toHaveBeenCalled();
    const failed = createHarness({ signError: new Error("failed") });
    await failed.coordinator.refresh();
    expect(failed.onUpdateEvent).not.toHaveBeenCalled();
    const response = { ...successResult(), response: { ...successResult().response, attempts: [refreshedAttempt] } };
    const continuation = createHarness({ initialState: successState(CURSOR), runnerResult: response });
    await continuation.coordinator.continue();
    expect(continuation.onUpdateEvent).not.toHaveBeenCalled();
    const stale = createHarness({ runner: async () => { stale.controller.reset(); return response; } });
    await stale.coordinator.refresh();
    expect(stale.onUpdateEvent).not.toHaveBeenCalled();
  });

  it("constructs frozen commands without effects", () => {
    const harness = createHarness();

    expect(Object.isFrozen(harness.coordinator)).toBe(true);
    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runJobExecutionAttemptList).not.toHaveBeenCalled();
  });

  it.each([
    ["missing credential", { credential: null }],
    ["missing Job scope", { scope: null }],
    ["origin drift", { apiOrigin: "https://other.example.test" }],
    ["unusable credential", { usable: false }]
  ] as const)("%s is a complete no-op", (_label, options) => {
    const harness = createHarness(options);

    harness.coordinator.refresh();

    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("admits semantic state before request allocation and signs the exact GET", async () => {
    const harness = createHarness();
    const expectedUrl = buildJobExecutionAttemptListUrl(
      createApiClient({ nmrApiOrigin: API_ORIGIN }),
      {
        jobRef: SCOPE.jobRef,
        includeDiagnostic: true,
        limit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS
      }
    );

    harness.coordinator.refresh();

    expect(harness.order.slice(0, 2)).toEqual(["semantic", "request"]);
    expect(harness.begin).toHaveBeenCalledOnce();
    expect(harness.executeRead).toHaveBeenCalledOnce();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "ExecutionAttempt refresh did not settle."
    );

    expect(harness.sign).toHaveBeenCalledOnce();
    expect(harness.sign.mock.calls[0]![0]).toMatchObject({
      url: expectedUrl,
      expectedApiOrigin: API_ORIGIN
    });
    expect(harness.runJobExecutionAttemptList).toHaveBeenCalledOnce();
    const request = harness.runJobExecutionAttemptList.mock.calls[0]![0];
    expect(request.signedRequest).toMatchObject({
      method: "GET",
      url: expectedUrl
    });
    expect(request.signedRequest.body).toBeUndefined();
    expect(request.expectedApiOrigin).toBe(API_ORIGIN);
  });

  it.each([
    [
      "malformed success",
      {
        status: "malformed-success",
        httpStatus: 200,
        problem: Object.freeze({
          status: 200,
          title: "Malformed job:one response"
        })
      } satisfies JobExecutionAttemptListResult,
      "malformed-response"
    ],
    [
      "oversized response",
      {
        status: "response-too-large",
        httpStatus: 200,
        message: "Response for job:one was too large."
      } satisfies JobExecutionAttemptListResult,
      "malformed-response"
    ],
    [
      "network failure",
      {
        status: "network-error",
        message: "Network failed for job:one."
      } satisfies JobExecutionAttemptListResult,
      "request-failure"
    ]
  ] as const)("maps %s without leaking request secrets", async (
    _label,
    result,
    cause
  ) => {
    const harness = createHarness({ runnerResult: result });

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.controller.read().status === "error",
      "ExecutionAttempt failure did not settle."
    );

    const state = harness.controller.read();
    expect(state).toMatchObject({ status: "error", cause });
    if (state.status === "error") {
      expect(state.message).not.toContain(SCOPE.jobRef);
    }
  });

  it("preserves preparation, port, and response-processing failure phases", async () => {
    const preparation = createHarness({
      signError: new Error("private signer detail")
    });
    preparation.coordinator.refresh();
    await waitUntil(
      () => preparation.controller.read().status === "error",
      "Preparation failure did not settle."
    );
    expect(preparation.controller.read()).toMatchObject({
      status: "error",
      cause: "request-failure",
      message: "Execution-attempt request could not be prepared."
    });
    expect(preparation.runtime.readHistory()).toEqual([]);

    const port = createHarness({
      runner: async () => {
        throw new Error("private runner detail");
      }
    });
    port.coordinator.refresh();
    await waitUntil(
      () => port.controller.read().status === "error",
      "Port failure did not settle."
    );
    expect(port.controller.read()).toMatchObject({
      status: "error",
      cause: "request-failure",
      message: "Execution-attempt request failed after handoff."
    });
    expect(port.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "port-failure"
    });

    const processing = createHarness({
      completeReadThrowsOnce: true
    });
    processing.coordinator.refresh();
    await waitUntil(
      () => processing.controller.read().status === "error",
      "Response-processing failure did not settle."
    );
    expect(processing.controller.read()).toMatchObject({
      status: "error",
      cause: "response-processing-failure",
      message: "Execution-attempt response could not be processed."
    });
    expect(processing.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "response-processing-failure"
    });
  });

  it("continues with the admitted cursor and no-ops when pagination is complete", async () => {
    const continuation = createHarness({
      initialState: successState(CURSOR)
    });

    continuation.coordinator.continue();
    await waitUntil(
      () => continuation.controller.read().status === "success",
      "ExecutionAttempt continuation did not settle."
    );
    expect(continuation.sign.mock.calls[0]![0].url).toBe(
      buildJobExecutionAttemptListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          jobRef: SCOPE.jobRef,
          includeDiagnostic: true,
          limit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
          cursor: CURSOR
        }
      )
    );

    const finished = createHarness({
      initialState: successState(null)
    });
    finished.coordinator.continue();
    expect(finished.begin).not.toHaveBeenCalled();
  });

  it("keeps a superseded handed-off read stale while the newer read settles", async () => {
    const first = deferred<JobExecutionAttemptListResult>();
    const second = deferred<JobExecutionAttemptListResult>();
    let invocation = 0;
    const harness = createHarness({
      runner: async () => {
        invocation += 1;
        return invocation === 1 ? first.promise : second.promise;
      }
    });

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.runJobExecutionAttemptList.mock.calls.length === 1,
      "First ExecutionAttempt runner was not invoked."
    );
    const firstSignal =
      harness.runJobExecutionAttemptList.mock.calls[0]![0].signal;

    harness.controller.reset();
    harness.coordinator.refresh();
    await waitUntil(
      () => harness.runJobExecutionAttemptList.mock.calls.length === 2,
      "Second ExecutionAttempt runner was not invoked."
    );

    expect(firstSignal.aborted).toBe(true);
    first.resolve(successResult(CURSOR));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(harness.controller.read().status).toBe("running");

    second.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().status === "success",
      "Newer ExecutionAttempt read did not settle."
    );

    const stopped = harness.runtime.readHistory().find((entry) => {
      const outcome = entry.snapshot.outcome;
      return outcome?.kind === "client" &&
        outcome.cause === "stopped-waiting";
    });
    expect(stopped?.snapshot.outcome).toEqual({
      kind: "client",
      cause: "stopped-waiting",
      message: "The GUI stopped waiting for this request."
    });
  });
});
