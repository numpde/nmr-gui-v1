import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  buildAnalysisKindListUrl,
  type AnalysisKindListResult
} from "../../../src/api/analysis-kind-list";
import { createApiClient } from "../../../src/api/client";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { createAnalysisKindController } from "../../../src/features/workspace/analysis-kind-controller";
import {
  createDirectoryDiscoveryReadCoordinator,
  type DirectoryDiscoveryReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/directory-discovery-read-coordinator";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import type { AnalysisKindDiscoveryState } from "../../../src/features/workspace/analysis-kind-discovery-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const SCOPE = Object.freeze({
  apiOrigin: API_ORIGIN,
  credentialRevision: 3,
  principalRef: principalRef("principal:operator"),
  projectRef: projectRef("project:alpha")
}) satisfies ProjectRequestScope;
const KIND = analysisKindRef("one");
const OTHER_KIND = analysisKindRef("other");
const CURSOR = testAnalysisKindListCursor("page-two");

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: principalRef(imported.principalRef)
  });
});

function successResult(
  analysisKindRefs = [KIND] as const,
  nextCursor: typeof CURSOR | null = null
): Extract<AnalysisKindListResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      analysisKinds: analysisKindRefs.map((ref) => ({
        analysisKindRef: ref,
        name: `Kind ${ref}`
      })),
      nextCursor
    }
  };
}

function successState(nextCursor: typeof CURSOR | null): AnalysisKindDiscoveryState {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    analysisKinds: successResult().response.analysisKinds,
    cursorHistory: [],
    nextCursor
  };
}

function signedGet(url: string): Rfc9421SignedRequest<"GET", undefined> {
  return { method: "GET", url, headers: {} } as unknown as
    Rfc9421SignedRequest<"GET", undefined>;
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

type Runner = DirectoryDiscoveryReadCoordinatorPorts["runAnalysisKindList"];

type HarnessOptions = Readonly<{
  credential?: AdmittedSigningCredential | null;
  scope?: ProjectRequestScope | null;
  apiOrigin?: string;
  usable?: boolean;
  manualReadAllowed?: boolean;
  selectionChangeAllowed?: () => boolean;
  selectedAnalysisKindRef?: typeof KIND | null;
  initialState?: AnalysisKindDiscoveryState;
  runner?: Runner;
  signError?: Error;
}>;

function createHarness(options: HarnessOptions = {}) {
  const controller = createAnalysisKindController(options.initialState);
  const runtime = createSignedRequestRuntime();
  const apiClient = createApiClient({
    nmrApiOrigin: options.apiOrigin ?? API_ORIGIN
  });
  const order: string[] = [];
  let liveScope = options.scope === null ? undefined : options.scope ?? SCOPE;
  let selectedAnalysisKindRef = options.selectedAnalysisKindRef ?? null;
  let outcomeAtSelection: unknown;
  const realBeginRead = controller.beginRead;
  const realCompleteRead = controller.completeRead;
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
    context: Parameters<typeof realCompleteRead>[2]
  ) => {
    order.push("settlement");
    return realCompleteRead(attempt, result, context);
  });
  const begin = vi.fn(() => {
    order.push("request");
    return runtime.begin("analysis-kind-list");
  });
  const executeRead = vi.fn((
    readOptions: Parameters<
      DirectoryDiscoveryReadCoordinatorPorts[
        "analysisKindRequests"
      ]["executeRead"]
    >[0]
  ) => runtime.executeRead(readOptions));
  const sign = vi.fn(async (
    input: Parameters<
      DirectoryDiscoveryReadCoordinatorPorts[
        "signedRequestPreparer"
      ]["sign"]
    >[0]
  ) => {
    if (options.signError !== undefined) throw options.signError;
    return signedGet(input.url);
  });
  const runAnalysisKindList = vi.fn(async (
    request: Parameters<Runner>[0]
  ): Promise<AnalysisKindListResult> =>
    options.runner?.(request) ?? successResult());
  const applyAnalysisKindSelection = vi.fn(() => {
    outcomeAtSelection = runtime.readHistory()[0]?.snapshot.outcome;
    order.push("selection");
  });

  const ports = {
    analysisKindController: {
      beginRead,
      ownsRead: controller.ownsRead,
      completeRead,
      selectionTarget: controller.selectionTarget
    },
    analysisKindRequests: { begin, executeRead },
    signedRequestPreparer: { sign },
    runAnalysisKindList,
    readAnalysisKindDiscovery: controller.read,
    readCurrentProjectScope: () => liveScope,
    readSelectedAnalysisKindRef: () => selectedAnalysisKindRef,
    readCredential: () =>
      options.credential === undefined ? credential : options.credential,
    readApiClient: () => apiClient,
    credentialIsUsable: (
      current: AdmittedSigningCredential | null,
      origin: string
    ) => options.usable !== false && current !== null && origin === API_ORIGIN,
    analysisKindManualReadAllowed: () =>
      options.manualReadAllowed !== false,
    analysisKindSelectionChangeAllowed:
      options.selectionChangeAllowed ?? (() => true),
    applyAnalysisKindSelection
  } satisfies DirectoryDiscoveryReadCoordinatorPorts;

  return {
    coordinator: createDirectoryDiscoveryReadCoordinator(ports),
    controller,
    runtime,
    order,
    beginRead,
    completeRead,
    begin,
    executeRead,
    sign,
    runAnalysisKindList,
    applyAnalysisKindSelection,
    readOutcomeAtSelection: () => outcomeAtSelection,
    setScope: (scope: ProjectRequestScope | undefined) => {
      liveScope = scope;
    },
    setSelectedAnalysisKindRef: (ref: typeof KIND | null) => {
      selectedAnalysisKindRef = ref;
    }
  };
}

describe("Directory discovery read coordinator AnalysisKind commands", () => {
  it("constructs frozen commands without effects", () => {
    const harness = createHarness();

    expect(Object.isFrozen(harness.coordinator)).toBe(true);
    expect(Object.isFrozen(harness.coordinator.analysisKinds)).toBe(true);
    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runAnalysisKindList).not.toHaveBeenCalled();
  });

  it.each([
    ["manual reads are blocked", { manualReadAllowed: false }],
    ["Project scope is missing", { scope: null }],
    ["credential is missing", { credential: null }],
    ["API origin has drifted", { apiOrigin: "https://other.example.test" }],
    ["credential is unusable", { usable: false }]
  ] as const)("%s is a complete refresh no-op", (_label, options) => {
    const harness = createHarness(options);

    harness.coordinator.analysisKinds.refresh();

    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("blocks manual continuation before reading or allocating", () => {
    const harness = createHarness({
      manualReadAllowed: false,
      initialState: successState(CURSOR)
    });

    harness.coordinator.analysisKinds.continue();

    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("admits semantic state before allocation and signs the exact GET", async () => {
    const harness = createHarness();

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind refresh did not settle."
    );

    expect(harness.order.slice(0, 2)).toEqual(["semantic", "request"]);
    expect(harness.sign).toHaveBeenCalledWith({
      credential,
      url: buildAnalysisKindListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          limit: ANALYSIS_KIND_LIST_MAX_ITEMS
        }
      ),
      expectedApiOrigin: API_ORIGIN
    });
    expect(harness.executeRead.mock.calls[0]![0]).toMatchObject({
      renderSecrets: [
        credential.credentialId,
        SCOPE.projectRef,
        encodeURIComponent(SCOPE.projectRef)
      ],
      sensitiveQueryNames: ["project_ref"]
    });
    const signedRequest = await harness.sign.mock.results[0]!.value;
    expect(harness.runAnalysisKindList.mock.calls[0]![0]).toMatchObject({
      signedRequest,
      expectedApiOrigin: API_ORIGIN
    });
    expect(harness.runAnalysisKindList.mock.calls[0]![0].signedRequest)
      .not.toHaveProperty("body");
    expect(harness.runAnalysisKindList.mock.calls[0]![0].signal)
      .toBeInstanceOf(AbortSignal);
  });

  it("allocates nothing when semantic admission rejects the target", () => {
    const harness = createHarness({ initialState: successState(CURSOR) });
    expect(harness.controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    })).toBeDefined();

    harness.coordinator.analysisKinds.refresh();

    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
  });

  it("captures continuation cursor from the admitted attempt", async () => {
    const harness = createHarness({ initialState: successState(CURSOR) });

    harness.coordinator.analysisKinds.continue();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind continuation did not settle."
    );

    expect(harness.sign.mock.calls[0]![0].url).toBe(
      buildAnalysisKindListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          limit: ANALYSIS_KIND_LIST_MAX_ITEMS,
          cursor: CURSOR
        }
      )
    );
    expect(harness.executeRead.mock.calls[0]![0].renderSecrets).toEqual([
      credential.credentialId,
      SCOPE.projectRef,
      encodeURIComponent(SCOPE.projectRef),
      CURSOR
    ]);
  });

  it("scoped refresh bypasses only the manual gate", async () => {
    const harness = createHarness({
      manualReadAllowed: false,
      selectionChangeAllowed: () => false
    });

    harness.coordinator.analysisKinds.refreshForScope(SCOPE);
    await waitUntil(
      () => harness.controller.read().status === "success",
      "Scoped AnalysisKind refresh did not settle."
    );
    expect(harness.begin).toHaveBeenCalledTimes(1);
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();

    const stale = { ...SCOPE, projectRef: projectRef("project:stale") };
    const staleHarness = createHarness({ manualReadAllowed: false });
    staleHarness.coordinator.analysisKinds.refreshForScope(stale);
    expect(staleHarness.beginRead).not.toHaveBeenCalled();
    expect(staleHarness.begin).not.toHaveBeenCalled();
  });

  it("reads selection authority when the result arrives", async () => {
    const pending = deferred<AnalysisKindListResult>();
    let selectionChangeAllowed = true;
    const harness = createHarness({
      runner: async () => pending.promise,
      selectionChangeAllowed: () => selectionChangeAllowed
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.runAnalysisKindList.mock.calls.length === 1,
      "AnalysisKind runner was not invoked."
    );
    selectionChangeAllowed = false;
    harness.setSelectedAnalysisKindRef(OTHER_KIND);
    pending.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind result did not settle."
    );

    expect(harness.completeRead.mock.calls[0]![2]).toEqual({
      currentScope: SCOPE,
      selectedAnalysisKindRef: OTHER_KIND,
      allowSelectionChange: false
    });
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
    expect(harness.order).toEqual(["semantic", "request", "settlement"]);
  });

  it("honors selection authority acquired while the request is in flight", async () => {
    const pending = deferred<AnalysisKindListResult>();
    let selectionChangeAllowed = false;
    const harness = createHarness({
      runner: async () => pending.promise,
      selectionChangeAllowed: () => selectionChangeAllowed
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.runAnalysisKindList.mock.calls.length === 1,
      "AnalysisKind runner was not invoked."
    );
    selectionChangeAllowed = true;
    pending.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind result did not settle."
    );

    expect(harness.completeRead.mock.calls[0]![2].allowSelectionChange)
      .toBe(true);
    expect(harness.applyAnalysisKindSelection).toHaveBeenCalledWith(KIND);
  });

  it("applies controller recommendations before developer settlement", async () => {
    const harness = createHarness();

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind recommendation did not settle."
    );

    expect(harness.order).toEqual([
      "semantic",
      "request",
      "settlement",
      "selection"
    ]);
    expect(harness.applyAnalysisKindSelection).toHaveBeenCalledWith(KIND);
    expect(harness.readOutcomeAtSelection()).toBeUndefined();
  });

  it("applies a missing-kind clearing recommendation", async () => {
    const harness = createHarness({ selectedAnalysisKindRef: OTHER_KIND });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "AnalysisKind clearing recommendation did not settle."
    );

    expect(harness.applyAnalysisKindSelection).toHaveBeenCalledWith(null);
  });

  it("translates returned failures without exposing response secrets", async () => {
    const harness = createHarness({
      runner: async () => ({
        status: "problem",
        httpStatus: 503,
        problem: {
          status: 503,
          title: `Private ${SCOPE.projectRef}`
        },
        problemSource: "informative-problem-json"
      })
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.controller.read().status === "problem",
      "Returned AnalysisKind failure did not settle."
    );

    expect(harness.controller.read()).toMatchObject({
      status: "problem",
      title: "Private [redacted]"
    });
    expect(JSON.stringify(harness.runtime.readHistory())).not.toContain(
      SCOPE.projectRef
    );
  });

  it.each([
    [
      "preparation",
      { signError: new Error("private signing failure") },
      "Analysis kinds could not be signed."
    ],
    [
      "port",
      { runner: async () => { throw new Error("private runner failure"); } },
      "Analysis kinds could not be loaded."
    ]
  ] as const)("settles %s failure safely", async (_phase, options, message) => {
    const harness = createHarness(options);

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.controller.read().status === "invalid",
      "AnalysisKind failure did not settle."
    );

    expect(harness.controller.read()).toMatchObject({ status: "invalid", message });
    expect(JSON.stringify(harness.controller.read())).not.toContain("private");
  });

  it.each([
    ["success", successResult([OTHER_KIND])],
    [
      "returned failure",
      { status: "network-error", message: "Private stale failure" } as const
    ]
  ])("keeps superseded %s stale while the newer read settles", async (
    _outcome,
    staleResult
  ) => {
    const first = deferred<AnalysisKindListResult>();
    const second = deferred<AnalysisKindListResult>();
    let invocation = 0;
    const harness = createHarness({
      runner: async () => {
        invocation += 1;
        return invocation === 1 ? first.promise : second.promise;
      }
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.runAnalysisKindList.mock.calls.length === 1,
      "First AnalysisKind runner was not invoked."
    );
    const firstSignal = harness.runAnalysisKindList.mock.calls[0]![0].signal;

    harness.controller.reset();
    harness.coordinator.analysisKinds.refresh();
    await waitUntil(
      () => harness.runAnalysisKindList.mock.calls.length === 2,
      "Second AnalysisKind runner was not invoked."
    );
    expect(firstSignal.aborted).toBe(true);

    first.resolve(staleResult);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(harness.controller.read().status).toBe("running");
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();

    second.resolve(successResult());
    await waitUntil(
      () => harness.controller.read().status === "success",
      "Newer AnalysisKind read did not settle."
    );
    expect(harness.applyAnalysisKindSelection).toHaveBeenCalledWith(KIND);
    expect(harness.runtime.readHistory()).toContainEqual(expect.objectContaining({
      snapshot: expect.objectContaining({
        outcome: {
          kind: "client",
          cause: "stopped-waiting",
          message: "The GUI stopped waiting for this request."
        }
      })
    }));
  });
});
