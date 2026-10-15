import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  PROJECT_LIST_MAX_ITEMS,
  PROJECT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/project-list";
import {
  buildProjectListUrl,
  type ProjectListResult
} from "../../../src/api/project-list";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import {
  createProjectReadCoordinator,
  type ProjectReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/project-read-coordinator";
import type {
  AdmittedSigningCredential
} from "../../../src/features/workspace/credential-session-controller";
import type {
  CredentialRequestScope
} from "../../../src/features/workspace/credential-request-scope";
import {
  createProjectDirectoryController,
  type ProjectDirectoryState
} from "../../../src/features/workspace/project-directory-controller";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { testProjectListCursor } from "../helpers/list-cursor-token";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const SCOPE = Object.freeze({
  apiOrigin: API_ORIGIN,
  credentialRevision: 3,
  principalRef: principalRef("principal:operator")
}) satisfies CredentialRequestScope;
const PROJECT = projectRef("project:alpha");
const PROJECT_ITEM = Object.freeze({
  projectRef: PROJECT,
  description: "Alpha"
});
const CURSOR = testProjectListCursor("page-two");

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
): Extract<ProjectListResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
      projects: Object.freeze([PROJECT_ITEM]),
      nextCursor
    }
  };
}

function successState(nextCursor: typeof CURSOR | null): ProjectDirectoryState {
  return {
    discovery: {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      projects: Object.freeze([PROJECT_ITEM]),
      cursorHistory: Object.freeze([]),
      nextCursor
    },
    selection: undefined
  };
}

function signedGet(url: string): Rfc9421SignedRequest<"GET", undefined> {
  return {
    method: "GET",
    url,
    headers: {}
  } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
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

type Runner = ProjectReadCoordinatorPorts["runProjectList"];

type HarnessOptions = Readonly<{
  credential?: AdmittedSigningCredential | null;
  scope?: CredentialRequestScope | null;
  apiOrigin?: string;
  usable?: boolean;
  selectionAllowed?: () => boolean;
  initialState?: ProjectDirectoryState;
  runner?: Runner;
  signError?: Error;
}>;

function createHarness(options: HarnessOptions = {}) {
  const controller = createProjectDirectoryController(options.initialState);
  const runtime = createSignedRequestRuntime();
  const apiClient = createApiClient({
    nmrApiOrigin: options.apiOrigin ?? API_ORIGIN
  });
  const order: string[] = [];
  const realBeginRead = controller.beginRead;
  const realCompleteRead = controller.completeRead;
  let lastSettlement: ReturnType<typeof realCompleteRead>;
  let outcomeAtSelection: unknown;
  const beginRead = vi.fn((
    scope: Parameters<typeof realBeginRead>[0],
    target: Parameters<typeof realBeginRead>[1]
  ) => {
    order.push("semantic");
    return realBeginRead(scope, target);
  });
  const completeRead = vi.fn((
    attempt: Parameters<typeof realCompleteRead>[0],
    result: Parameters<typeof realCompleteRead>[1],
    completionOptions: Parameters<typeof realCompleteRead>[2]
  ) => {
    order.push("settlement");
    lastSettlement = realCompleteRead(attempt, result, completionOptions);
    return lastSettlement;
  });
  const begin = vi.fn(() => {
    order.push("request");
    return runtime.begin("project-list");
  });
  const executeRead = vi.fn((
    readOptions: Parameters<
      ProjectReadCoordinatorPorts["requests"]["executeRead"]
    >[0]
  ) => runtime.executeRead(readOptions));
  const sign = vi.fn(async (
    input: Parameters<
      ProjectReadCoordinatorPorts["signedRequestPreparer"]["sign"]
    >[0]
  ) => {
    if (options.signError !== undefined) throw options.signError;
    return signedGet(input.url);
  });
  const runProjectList = vi.fn(async (
    request: Parameters<Runner>[0]
  ): Promise<ProjectListResult> =>
    options.runner?.(request) ?? successResult());
  const applyProjectSelection = vi.fn((
    _change: Parameters<
      ProjectReadCoordinatorPorts["applyProjectSelection"]
    >[0]
  ) => {
    outcomeAtSelection = runtime.readHistory()[0]?.snapshot.outcome;
    order.push("selection");
  });
  const selectionAllowed = options.selectionAllowed ?? (() => true);

  const ports = {
    controller: {
      beginRead,
      ownsRead: controller.ownsRead,
      completeRead
    },
    requests: { begin, executeRead },
    signedRequestPreparer: { sign },
    runProjectList,
    readProjectDiscovery: () => controller.read().discovery,
    readCurrentCredentialScope: () =>
      options.scope === null ? undefined : options.scope ?? SCOPE,
    readCredential: () =>
      options.credential === undefined ? credential : options.credential,
    readApiClient: () => apiClient,
    credentialIsUsable: (
      current: AdmittedSigningCredential | null,
      origin: string
    ) => options.usable !== false && current !== null && origin === API_ORIGIN,
    projectSelectionChangeAllowed: selectionAllowed,
    applyProjectSelection
  } satisfies ProjectReadCoordinatorPorts;

  return {
    coordinator: createProjectReadCoordinator(ports),
    controller,
    runtime,
    order,
    beginRead,
    completeRead,
    begin,
    executeRead,
    sign,
    runProjectList,
    applyProjectSelection,
    readLastSettlement: () => lastSettlement,
    readOutcomeAtSelection: () => outcomeAtSelection
  };
}

describe("Project read coordinator", () => {
  it("constructs frozen commands without effects", () => {
    const harness = createHarness();

    expect(Object.isFrozen(harness.coordinator)).toBe(true);
    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runProjectList).not.toHaveBeenCalled();
  });

  it.each([
    ["missing credential", { credential: null }],
    ["missing credential scope", { scope: null }],
    ["origin drift", { apiOrigin: "https://other.example.test" }],
    ["unusable credential", { usable: false }]
  ] as const)("%s is a complete no-op", (_label, options) => {
    const harness = createHarness(options);

    harness.coordinator.refresh();

    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("admits semantic state before allocation and signs the exact GET", async () => {
    const harness = createHarness();

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.controller.read().discovery.status === "success",
      "Project refresh did not settle."
    );

    expect(harness.order.slice(0, 2)).toEqual(["semantic", "request"]);
    expect(harness.sign).toHaveBeenCalledWith({
      credential,
      url: buildProjectListUrl(createApiClient({ nmrApiOrigin: API_ORIGIN }), {
        limit: PROJECT_LIST_MAX_ITEMS
      }),
      expectedApiOrigin: API_ORIGIN
    });
    const prepared = await harness.sign.mock.results[0]!.value;
    expect(harness.executeRead.mock.calls[0]![0].renderSecrets)
      .toEqual([credential.credentialId]);
    expect(harness.runProjectList.mock.calls[0]![0]).toMatchObject({
      signedRequest: prepared,
      expectedApiOrigin: API_ORIGIN
    });
    expect(harness.runProjectList.mock.calls[0]![0].signal).toBeInstanceOf(
      AbortSignal
    );
  });

  it("allocates nothing when semantic admission rejects the target", () => {
    const harness = createHarness({
      initialState: successState(CURSOR)
    });
    const running = harness.controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    });
    expect(running).toBeDefined();

    harness.coordinator.refresh();

    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("captures continuation cursor from the admitted attempt", async () => {
    const harness = createHarness({ initialState: successState(CURSOR) });

    harness.coordinator.continue();
    await waitUntil(
      () => harness.controller.read().discovery.status === "success",
      "Project continuation did not settle."
    );

    expect(harness.sign.mock.calls[0]![0].url).toBe(
      buildProjectListUrl(createApiClient({ nmrApiOrigin: API_ORIGIN }), {
        limit: PROJECT_LIST_MAX_ITEMS,
        cursor: CURSOR
      })
    );
    expect(harness.executeRead.mock.calls[0]![0].renderSecrets)
      .toEqual([credential.credentialId, CURSOR]);
  });

  it("refreshes Projects while selection is locked without selecting a Project", async () => {
    const harness = createHarness({ selectionAllowed: () => false });
    harness.coordinator.refresh();
    await waitUntil(() => harness.controller.read().discovery.status === "success",
      "Project result did not settle.");
    expect(harness.runProjectList).toHaveBeenCalledOnce();
    expect(harness.completeRead.mock.calls[0]![2]).toEqual({ allowAutomaticSelectionChange: false });
    expect(harness.controller.read().selection).toBeUndefined();
  });

  it("settles before applying selection and uses live selection authority", async () => {
    const pending = deferred<ProjectListResult>();
    let selectionAllowed = true;
    const harness = createHarness({
      selectionAllowed: () => selectionAllowed,
      runner: async () => pending.promise
    });

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.runProjectList.mock.calls.length === 1,
      "Project runner was not invoked."
    );
    selectionAllowed = false;
    pending.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().discovery.status === "success",
      "Project result did not settle."
    );

    expect(harness.order).toEqual([
      "semantic",
      "request",
      "settlement",
      "selection"
    ]);
    expect(harness.completeRead.mock.calls[0]![2]).toEqual({
      allowAutomaticSelectionChange: false
    });
    expect(harness.applyProjectSelection.mock.calls[0]![0]).toBe(
      harness.readLastSettlement()!.selection
    );
    expect(harness.readOutcomeAtSelection()).toBeUndefined();
    expect(harness.controller.read().selection).toBeUndefined();
  });

  it("applies the exact settlement for an accepted returned failure", async () => {
    const harness = createHarness({
      runner: async () => ({
        status: "network-error",
        message: "Project-list request failed."
      })
    });

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.controller.read().discovery.status === "network-error",
      "Returned Project failure did not settle."
    );

    expect(harness.applyProjectSelection).toHaveBeenCalledTimes(1);
    expect(harness.applyProjectSelection.mock.calls[0]![0]).toBe(
      harness.readLastSettlement()!.selection
    );
    expect(harness.readOutcomeAtSelection()).toBeUndefined();
  });

  it.each([
    [
      "preparation",
      { signError: new Error("private signing failure") },
      "Project list could not be signed."
    ],
    [
      "port",
      { runner: async () => { throw new Error("private runner failure"); } },
      "Project list could not be loaded."
    ]
  ] as const)("settles %s failure safely", async (_phase, options, message) => {
    const harness = createHarness(options);

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.controller.read().discovery.status === "invalid",
      "Project failure did not settle."
    );

    expect(harness.controller.read().discovery).toMatchObject({
      status: "invalid",
      message
    });
    expect(harness.applyProjectSelection).toHaveBeenCalledTimes(1);
  });

  it("keeps a superseded read stale while the newer read settles", async () => {
    const first = deferred<ProjectListResult>();
    const second = deferred<ProjectListResult>();
    let invocation = 0;
    const harness = createHarness({
      runner: async () => {
        invocation += 1;
        return invocation === 1 ? first.promise : second.promise;
      }
    });

    harness.coordinator.refresh();
    await waitUntil(
      () => harness.runProjectList.mock.calls.length === 1,
      "First Project runner was not invoked."
    );
    const firstSignal = harness.runProjectList.mock.calls[0]![0].signal;

    harness.controller.reset();
    harness.coordinator.refresh();
    await waitUntil(
      () => harness.runProjectList.mock.calls.length === 2,
      "Second Project runner was not invoked."
    );

    expect(firstSignal.aborted).toBe(true);
    first.resolve(successResult(CURSOR));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(harness.controller.read().discovery.status).toBe("running");
    expect(harness.applyProjectSelection).not.toHaveBeenCalled();

    second.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().discovery.status === "success",
      "Newer Project read did not settle."
    );
    expect(harness.applyProjectSelection).toHaveBeenCalledTimes(1);
    const stopped = harness.runtime.readHistory().find((entry) => {
      const outcome = entry.snapshot.outcome;
      return outcome?.kind === "client" && outcome.cause === "stopped-waiting";
    });
    expect(stopped?.snapshot.outcome).toEqual({
      kind: "client",
      cause: "stopped-waiting",
      message: "The GUI stopped waiting for this request."
    });
  });
});

it("revalidates the loaded window without publishing partial pages or replacing equal content", async () => {
  const beta = { projectRef: projectRef("project:beta"), description: "Beta" };
  const accepted = [PROJECT_ITEM, beta];
  const oldCursor = testProjectListCursor("b2xk");
  const freshCursor = testProjectListCursor("ZnJlc2g");
  const lastPage = deferred<ProjectListResult>();
  const harness = createHarness({ initialState: {
    discovery: { status: "success", ...SCOPE, httpStatus: 200, projects: accepted,
      cursorHistory: [oldCursor], nextCursor: null }, selection: undefined
  }, runner: async request => new URL(request.signedRequest.url).searchParams.has("cursor")
    ? lastPage.promise : { ...successResult(freshCursor), response: { ...successResult(freshCursor).response,
      projects: [{ ...PROJECT_ITEM }] } }
  });
  harness.coordinator.refresh();
  await waitUntil(() => harness.runProjectList.mock.calls.length === 2, "Second revalidation page was not requested.");
  expect(harness.completeRead).not.toHaveBeenCalled();
  const running = harness.controller.read().discovery;
  expect(running.status).toBe("running");
  if (running.status === "idle") throw new Error("Expected retained directory.");
  expect(running.projects).toBe(accepted);
  expect(harness.runtime.readHistory().some(entry => entry.snapshot.outcome?.kind === "response")).toBe(true);
  lastPage.resolve({ ...successResult(), response: { ...successResult().response, projects: [{ ...beta }] } });
  await waitUntil(() => harness.controller.read().discovery.status === "success", "Revalidation did not settle.");
  const settled = harness.controller.read().discovery;
  if (settled.status === "idle") throw new Error("Expected accepted directory.");
  expect(settled.projects).toBe(accepted);
  expect(settled.cursorHistory).toEqual([freshCursor]);
  expect(harness.completeRead).toHaveBeenCalledOnce();
});
it("keeps the accepted window when a later revalidation page fails and retries from the start", async () => {
  const accepted = [PROJECT_ITEM];
  const cursor = testProjectListCursor("page-two");
  let call = 0;
  const harness = createHarness({ initialState: {
    discovery: { status: "success", ...SCOPE, httpStatus: 200, projects: accepted,
      cursorHistory: [cursor], nextCursor: null }, selection: undefined
  }, runner: async () => ++call === 2 ? { status: "network-error", message: "Second page failed." }
    : successResult(cursor)
  });
  harness.coordinator.refresh();
  await waitUntil(() => harness.controller.read().discovery.status === "network-error", "Failure did not settle.");
  const failed = harness.controller.read().discovery;
  if (failed.status === "idle") throw new Error("Expected retained directory.");
  expect(failed.projects).toBe(accepted);
  expect(failed.cursorHistory).toEqual([cursor]);
  harness.coordinator.refresh();
  await waitUntil(() => harness.runProjectList.mock.calls.length >= 3, "Retry was not dispatched.");
  expect(new URL(harness.runProjectList.mock.calls[2]![0].signedRequest.url).searchParams.has("cursor")).toBe(false);
});

it("covers one previously loaded page even when the server now splits it into two", async () => {
  const beta = { projectRef: projectRef("project:beta"), description: "Beta" };
  const accepted = [PROJECT_ITEM, beta];
  const cursor = testProjectListCursor("ZnJlc2g");
  const harness = createHarness({ initialState: {
    discovery: { status: "success", ...SCOPE, httpStatus: 200, projects: accepted,
      cursorHistory: [], nextCursor: null }, selection: undefined
  }, runner: async request => ({ ...successResult(), response: {
    ...successResult().response,
    projects: new URL(request.signedRequest.url).searchParams.has("cursor") ? [{ ...beta }] : [{ ...PROJECT_ITEM }],
    nextCursor: new URL(request.signedRequest.url).searchParams.has("cursor") ? null : cursor
  } }) });
  harness.coordinator.refresh();
  await waitUntil(() => harness.controller.read().discovery.status === "success", "Revalidation did not settle.");
  const settled = harness.controller.read().discovery;
  if (settled.status === "idle") throw new Error("Expected accepted directory.");
  expect(settled.projects).toBe(accepted);
  expect(harness.runProjectList).toHaveBeenCalledTimes(2);
});
