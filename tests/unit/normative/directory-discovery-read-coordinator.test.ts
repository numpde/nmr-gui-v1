import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  buildAnalysisKindListUrl,
  type AnalysisKindListResult
} from "../../../src/api/analysis-kind-list";
import {
  buildAnalysisProviderListUrl,
  type AnalysisProviderListResult
} from "../../../src/api/analysis-provider-list";
import { createApiClient } from "../../../src/api/client";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/analysis-kind-list";
import {
  ANALYSIS_PROVIDER_LIST_MAX_ITEMS
} from "../../../src/api/analysis-provider-list";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { createAnalysisKindController } from "../../../src/features/workspace/analysis-kind-controller";
import { createJobCreateController } from "../../../src/features/workspace/job-create-controller";
import { jobCreateAnalysisKindSelection } from "../../../src/features/workspace/job-create-workflow";
import { selectionTarget } from "../../../src/features/workspace/selection-target";
import { createAnalysisProviderController } from "../../../src/features/workspace/analysis-provider-controller";
import type { AnalysisProviderDiscoveryState } from "../../../src/features/workspace/analysis-provider-discovery-state";
import {
  createDirectoryDiscoveryReadCoordinator,
  type DirectoryDiscoveryReadCoordinatorPorts
} from "../../../src/features/workspace/coordinators/directory-discovery-read-coordinator";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import type { AnalysisKindDiscoveryState } from "../../../src/features/workspace/analysis-kind-discovery-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  testAnalysisKindListCursor,
  testAnalysisProviderListCursor
} from "../helpers/list-cursor-token";
import {
  analysisKindRef,
  principalRef,
  projectRef,
  providerRef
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
const PROVIDER_CURSOR = testAnalysisProviderListCursor("bmV4dA");

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: principalRef(imported.principalRef)
  });
});

function successResult(
  analysisKindRefs: readonly (typeof KIND)[] = [KIND],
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

function successState(
  nextCursor: typeof CURSOR | null,
  analysisKindRefs: readonly (typeof KIND)[] = [KIND]
): AnalysisKindDiscoveryState {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    analysisKinds: successResult(analysisKindRefs).response.analysisKinds,
    cursorHistory: [],
    nextCursor
  };
}

function providerSuccessResult(
  nextCursor: typeof PROVIDER_CURSOR | null = null
): Extract<AnalysisProviderListResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      providers: [{
        providerRef: providerRef("provider:one"),
        displayName: "Provider One",
        providerDescription: "Provider description",
        offeringDescription: "Offering description",
        lastHelloAt: "2026-08-08T09:00:00Z"
      }],
      nextCursor
    }
  };
}

function providerSuccessState(
  nextCursor: typeof PROVIDER_CURSOR | null
): AnalysisProviderDiscoveryState {
  return {
    status: "success",
    ...SCOPE,
    analysisKindRef: KIND,
    httpStatus: 200,
    providers: providerSuccessResult().response.providers,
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
type ProviderRunner =
  DirectoryDiscoveryReadCoordinatorPorts["runAnalysisProviderList"];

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
  providerInitialState?: AnalysisProviderDiscoveryState;
  providerRunner?: ProviderRunner;
  providerAdmissionRejected?: boolean;
  providerResponseProcessingError?: Error;
  signError?: Error;
}>;

function createHarness(options: HarnessOptions = {}) {
  const controller = createAnalysisKindController(options.initialState);
  const providerController = createAnalysisProviderController(
    options.providerInitialState
  );
  const realCompleteProviderRead = providerController.completeRead;
  const runtime = createSignedRequestRuntime();
  const apiClient = createApiClient({
    nmrApiOrigin: options.apiOrigin ?? API_ORIGIN
  });
  const order: string[] = [];
  let liveScope = options.scope === null ? undefined : options.scope ?? SCOPE;
  let selectedAnalysisKindRef = options.selectedAnalysisKindRef ?? null;
  let projectSelection = selectionTarget(SCOPE, SCOPE.projectRef);
  let workflow = createJobCreateController().read().workflow;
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
  const beginProviderRead = vi.fn((
    scope: Parameters<typeof providerController.beginRead>[0],
    target: Parameters<typeof providerController.beginRead>[1]
  ) => {
    order.push("provider-semantic");
    if (options.providerAdmissionRejected) return undefined;
    return providerController.beginRead(scope, target);
  });
  const beginProviderRequest = vi.fn(() => {
    order.push("provider-request");
    return runtime.begin("analysis-provider-list");
  });
  let providerCompletionCount = 0;
  const completeProviderRead = vi.fn((
    attempt: Parameters<typeof realCompleteProviderRead>[0],
    currentScope: Parameters<typeof realCompleteProviderRead>[1],
    result: Parameters<typeof realCompleteProviderRead>[2]
  ) => {
    providerCompletionCount += 1;
    if (
      options.providerResponseProcessingError !== undefined &&
      providerCompletionCount === 1
    ) {
      throw options.providerResponseProcessingError;
    }
    return realCompleteProviderRead(attempt, currentScope, result);
  });
  const executeRead = vi.fn((
    readOptions: Parameters<
      DirectoryDiscoveryReadCoordinatorPorts[
        "analysisKindRequests"
      ]["executeRead"]
    >[0]
  ) => runtime.executeRead(readOptions));
  const executeProviderRead = vi.fn((
    readOptions: Parameters<
      DirectoryDiscoveryReadCoordinatorPorts[
        "analysisProviderRequests"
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
  const runAnalysisProviderList = vi.fn(async (
    request: Parameters<ProviderRunner>[0]
  ): Promise<AnalysisProviderListResult> =>
    options.providerRunner?.(request) ?? providerSuccessResult());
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
    analysisProviderController: {
      beginRead: beginProviderRead,
      ownsRead: providerController.ownsRead,
      completeRead: completeProviderRead
    },
    analysisKindRequests: { begin, executeRead },
    analysisProviderRequests: {
      begin: beginProviderRequest,
      executeRead: executeProviderRead
    },
    signedRequestPreparer: { sign },
    runAnalysisKindList,
    runAnalysisProviderList,
    readAnalysisKindDiscovery: controller.read,
    readAnalysisProviderDiscovery: providerController.read,
    readCurrentProjectScope: () => liveScope,
    readProjectSelection: () => projectSelection,
    readJobCreate: () => workflow,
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
    providerController,
    runtime,
    order,
    beginRead,
    completeRead,
    begin,
    beginProviderRead,
    beginProviderRequest,
    completeProviderRead,
    executeRead,
    executeProviderRead,
    sign,
    runAnalysisKindList,
    runAnalysisProviderList,
    applyAnalysisKindSelection,
    readOutcomeAtSelection: () => outcomeAtSelection,
    setScope: (scope: ProjectRequestScope | undefined) => {
      liveScope = scope;
    },
    setSelectedAnalysisKindRef: (ref: typeof KIND | null) => {
      selectedAnalysisKindRef = ref;
      if (workflow.tag !== "editing") throw new Error("Expected editing workflow.");
      workflow = { ...workflow, draft: { ...workflow.draft, analysisKindSelection: jobCreateAnalysisKindSelection(ref) } };
    },
    replaceProjectSelection: () => {
      projectSelection = { ...projectSelection };
    },
    replaceWorkflow: () => {
      if (workflow.tag !== "editing") throw new Error("Expected editing workflow.");
      workflow = { ...workflow, draft: { ...workflow.draft, description: "Edited during publication" } };
    }
  };
}

describe("Directory discovery read coordinator AnalysisKind commands", () => {
  it("constructs frozen commands without effects", () => {
    const harness = createHarness();

    expect(Object.isFrozen(harness.coordinator)).toBe(true);
    expect(Object.isFrozen(harness.coordinator.analysisKinds)).toBe(true);
    expect(Object.isFrozen(harness.coordinator.analysisProviders)).toBe(true);
    expect(harness.beginRead).not.toHaveBeenCalled();
    expect(harness.begin).not.toHaveBeenCalled();
    expect(harness.executeRead).not.toHaveBeenCalled();
    expect(harness.sign).not.toHaveBeenCalled();
    expect(harness.runAnalysisKindList).not.toHaveBeenCalled();
    expect(harness.beginProviderRead).not.toHaveBeenCalled();
    expect(harness.beginProviderRequest).not.toHaveBeenCalled();
    expect(harness.runAnalysisProviderList).not.toHaveBeenCalled();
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

  it("automatic refresh bypasses only the manual gate", async () => {
    const harness = createHarness({
      manualReadAllowed: false,
      selectionChangeAllowed: () => false
    });

    harness.coordinator.analysisKinds.refreshAfterProjectSelection();
    await waitUntil(
      () => harness.controller.read().status === "success",
      "Scoped AnalysisKind refresh did not settle."
    );
    expect(harness.begin).toHaveBeenCalledTimes(1);
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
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

  it("settles an automatic kind-to-provider read without starting another kind read", async () => {
    const harness = createHarness();
    harness.applyAnalysisKindSelection.mockImplementation(() => {
      harness.setSelectedAnalysisKindRef(KIND);
      harness.coordinator.analysisProviders.refresh();
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(() => harness.providerController.read().status === "success", "Provider result did not settle.");

    expect(harness.runAnalysisKindList).toHaveBeenCalledOnce();
    expect(harness.runAnalysisProviderList).toHaveBeenCalledOnce();
    expect(harness.applyAnalysisKindSelection).toHaveBeenCalledOnce();
  });

  it.each(["scope", "selection", "selection-aba", "project-aba", "draft-edit", "lock", "discovery"])("ignores a recommendation superseded during %s publication", async (changed) => {
    let selectionAllowed = true;
    const harness = createHarness({ selectionChangeAllowed: () => selectionAllowed });
    harness.controller.subscribe(() => {
      if (harness.controller.read().status !== "success") return;
      if (changed === "scope") harness.setScope({ ...SCOPE, projectRef: projectRef("project:other") });
      if (changed === "selection") harness.setSelectedAnalysisKindRef(OTHER_KIND);
      if (changed === "selection-aba") { harness.setSelectedAnalysisKindRef(OTHER_KIND); harness.setSelectedAnalysisKindRef(null); }
      if (changed === "project-aba") harness.replaceProjectSelection();
      if (changed === "draft-edit") harness.replaceWorkflow();
      if (changed === "lock") selectionAllowed = false;
      if (changed === "discovery") harness.controller.reset();
    });

    harness.coordinator.analysisKinds.refresh();
    await waitUntil(() => harness.completeRead.mock.calls.length === 1, "AnalysisKind result did not settle.");
    if (changed === "draft-edit") expect(harness.applyAnalysisKindSelection).toHaveBeenCalledOnce();
    else expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
  });

  it("ignores a recommendation from a Project selection replaced while the read is pending", async () => {
    const pending = deferred<AnalysisKindListResult>();
    const harness = createHarness({ runner: () => pending.promise });
    harness.coordinator.analysisKinds.refresh();
    await waitUntil(() => harness.runAnalysisKindList.mock.calls.length === 1, "AnalysisKind runner was not invoked.");
    harness.replaceProjectSelection();
    pending.resolve(successResult());
    await waitUntil(() => harness.completeRead.mock.calls.length === 1, "AnalysisKind result did not settle.");
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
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
        retryAfterMs: 60_000,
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
      title: "Private [redacted]. Wait at least 60 seconds before retrying."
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

describe("Directory discovery read coordinator AnalysisProvider commands", () => {
  const providerAuthority = {
    initialState: successState(null),
    selectedAnalysisKindRef: KIND
  } as const;

  it.each([
    ["Project scope is missing", { ...providerAuthority, scope: null }],
    ["AnalysisKind selection is missing", {
      ...providerAuthority,
      selectedAnalysisKindRef: null
    }],
    ["AnalysisKind is absent from the current directory", {
      initialState: successState(null, [OTHER_KIND]),
      selectedAnalysisKindRef: KIND
    }],
    ["credential is missing", { ...providerAuthority, credential: null }],
    ["API origin has drifted", {
      ...providerAuthority,
      apiOrigin: "https://other.example.test"
    }],
    ["credential is unusable", { ...providerAuthority, usable: false }]
  ] as const)("%s is a complete no-op", (_label, options) => {
    const harness = createHarness(options);

    harness.coordinator.analysisProviders.refresh();

    expect(harness.beginProviderRead).not.toHaveBeenCalled();
    expect(harness.beginProviderRequest).not.toHaveBeenCalled();
    expect(harness.executeProviderRead).not.toHaveBeenCalled();
  });

  it("admits the exact hierarchy before allocation and signs the exact GET", async () => {
    const harness = createHarness(providerAuthority);

    harness.coordinator.analysisProviders.refresh();
    await waitUntil(
      () => harness.providerController.read().status === "success",
      "AnalysisProvider refresh did not settle."
    );

    expect(harness.order.slice(0, 2)).toEqual([
      "provider-semantic",
      "provider-request"
    ]);
    expect(harness.sign).toHaveBeenCalledWith({
      credential,
      url: buildAnalysisProviderListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          analysisKindRef: KIND,
          limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS
        }
      ),
      expectedApiOrigin: API_ORIGIN
    });
    const readOptions = harness.executeProviderRead.mock.calls[0]![0];
    expect(readOptions.renderSecrets).toEqual([
      credential.credentialId,
      SCOPE.projectRef,
      KIND
    ]);
    expect(readOptions.renderSecrets).not.toContain(providerRef("provider:one"));
    expect(readOptions.renderSecrets).not.toContain("Provider description");
    expect(readOptions.sensitiveQueryNames).toEqual([
      "project_ref",
      "analysis_kind_ref"
    ]);
    const signedRequest = await harness.sign.mock.results[0]!.value;
    expect(harness.runAnalysisProviderList.mock.calls[0]![0]).toMatchObject({
      signedRequest,
      expectedApiOrigin: API_ORIGIN
    });
    expect(harness.runAnalysisProviderList.mock.calls[0]![0].signal)
      .toBeInstanceOf(AbortSignal);
    expect(harness.runAnalysisProviderList.mock.calls[0]![0].signedRequest)
      .not.toHaveProperty("body");
    expect(harness.completeProviderRead.mock.calls[0]![1]).toEqual({
      ...SCOPE,
      analysisKindRef: KIND
    });
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
  });

  it("allocates nothing when provider semantic admission rejects", () => {
    const harness = createHarness({
      ...providerAuthority,
      providerAdmissionRejected: true
    });

    harness.coordinator.analysisProviders.refresh();

    expect(harness.beginProviderRead).toHaveBeenCalledTimes(1);
    expect(harness.beginProviderRequest).not.toHaveBeenCalled();
    expect(harness.executeProviderRead).not.toHaveBeenCalled();
  });

  it("captures the provider cursor from the admitted attempt", async () => {
    const harness = createHarness({
      ...providerAuthority,
      providerInitialState: providerSuccessState(PROVIDER_CURSOR)
    });

    harness.coordinator.analysisProviders.continue();
    await waitUntil(
      () => harness.providerController.read().status === "success",
      "AnalysisProvider continuation did not settle."
    );

    expect(harness.sign.mock.calls[0]![0].url).toBe(
      buildAnalysisProviderListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          analysisKindRef: KIND,
          limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
          cursor: PROVIDER_CURSOR
        }
      )
    );
    expect(harness.executeProviderRead.mock.calls[0]![0].renderSecrets)
      .toEqual([
        credential.credentialId,
        SCOPE.projectRef,
        KIND,
        PROVIDER_CURSOR
      ]);
  });

  it("does nothing when no provider continuation is published", () => {
    const harness = createHarness({
      ...providerAuthority,
      providerInitialState: providerSuccessState(null)
    });

    harness.coordinator.analysisProviders.continue();

    expect(harness.beginProviderRead).not.toHaveBeenCalled();
    expect(harness.beginProviderRequest).not.toHaveBeenCalled();
  });

  it("retries a failed provider continuation with its retained cursor", async () => {
    let invocation = 0;
    const harness = createHarness({
      ...providerAuthority,
      providerInitialState: providerSuccessState(PROVIDER_CURSOR),
      providerRunner: async () => {
        invocation += 1;
        return invocation === 1
          ? { status: "network-error", message: "Provider request failed." }
          : providerSuccessResult();
      }
    });

    harness.coordinator.analysisProviders.continue();
    await waitUntil(
      () => harness.providerController.read().status === "network-error",
      "Failed AnalysisProvider continuation did not settle."
    );
    harness.coordinator.analysisProviders.continue();
    expect(harness.providerController.read()).toMatchObject({
      status: "running",
      loadingCursor: PROVIDER_CURSOR,
      providers: providerSuccessResult().response.providers
    });
    await waitUntil(
      () => harness.providerController.read().status === "success",
      "Retried AnalysisProvider continuation did not settle."
    );

    expect(harness.sign).toHaveBeenCalledTimes(2);
    expect(harness.sign.mock.calls.map(([input]) => input.url)).toEqual([
      buildAnalysisProviderListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          analysisKindRef: KIND,
          limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
          cursor: PROVIDER_CURSOR
        }
      ),
      buildAnalysisProviderListUrl(
        createApiClient({ nmrApiOrigin: API_ORIGIN }),
        {
          projectRef: SCOPE.projectRef,
          analysisKindRef: KIND,
          limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
          cursor: PROVIDER_CURSOR
        }
      )
    ]);
  });

  it.each([
    ["Project", providerSuccessResult()],
    [
      "AnalysisKind",
      { status: "network-error", message: "Private stale failure" } as const
    ]
  ] as const)(
    "%s drift makes provider work stale",
    async (drift, staleResult) => {
      const pending = deferred<AnalysisProviderListResult>();
      const harness = createHarness({
        initialState: successState(null, [KIND, OTHER_KIND]),
        selectedAnalysisKindRef: KIND,
        providerRunner: async () => pending.promise
      });

      harness.coordinator.analysisProviders.refresh();
      await waitUntil(
        () => harness.runAnalysisProviderList.mock.calls.length === 1,
        "AnalysisProvider runner was not invoked."
      );
      if (drift === "Project") {
        harness.setScope({
          ...SCOPE,
          projectRef: projectRef("project:other")
        });
      } else {
        harness.setSelectedAnalysisKindRef(OTHER_KIND);
      }
      pending.resolve(staleResult);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      expect(harness.providerController.read().status).toBe("running");
      expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
    }
  );

  it("an AnalysisKind directory reset makes provider work stale", async () => {
    const pending = deferred<AnalysisProviderListResult>();
    const harness = createHarness({
      ...providerAuthority,
      providerRunner: async () => pending.promise
    });

    harness.coordinator.analysisProviders.refresh();
    await waitUntil(
      () => harness.runAnalysisProviderList.mock.calls.length === 1,
      "AnalysisProvider runner was not invoked."
    );
    harness.controller.reset();
    pending.resolve(providerSuccessResult());
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(harness.providerController.read().status).toBe("running");
    expect(harness.applyAnalysisKindSelection).not.toHaveBeenCalled();
  });

  it("translates returned provider failures with exact scope redaction", async () => {
    const harness = createHarness({
      ...providerAuthority,
      providerRunner: async () => ({
        status: "problem",
        httpStatus: 503,
        retryAfterMs: 60_000,
        problem: {
          status: 503,
          title: `Private ${SCOPE.projectRef} ${KIND}`
        },
        problemSource: "informative-problem-json"
      })
    });

    harness.coordinator.analysisProviders.refresh();
    await waitUntil(
      () => harness.providerController.read().status === "problem",
      "Returned AnalysisProvider failure did not settle."
    );

    expect(harness.providerController.read()).toMatchObject({
      status: "problem",
      title: "Private [redacted] [redacted]. Wait at least 60 seconds before retrying."
    });
  });

  it.each([
    [
      "preparation",
      { signError: new Error("private provider signing failure") },
      "Analysis providers could not be signed."
    ],
    [
      "port",
      {
        providerRunner: async () => {
          throw new Error("private provider runner failure");
        }
      },
      "Analysis providers could not be loaded."
    ],
    [
      "response-processing",
      {
        providerResponseProcessingError:
          new Error("private provider processing failure")
      },
      "Analysis providers could not be loaded."
    ]
  ] as const)("settles provider %s failure safely", async (
    _phase,
    options,
    message
  ) => {
    const harness = createHarness({ ...providerAuthority, ...options });

    harness.coordinator.analysisProviders.refresh();
    await waitUntil(
      () => harness.providerController.read().status === "invalid",
      "AnalysisProvider failure did not settle."
    );

    expect(harness.providerController.read()).toMatchObject({
      status: "invalid",
      message
    });
    expect(JSON.stringify(harness.providerController.read()))
      .not.toContain("private provider");
  });
});
