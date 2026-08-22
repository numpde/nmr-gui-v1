import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import {
  analysisProviderItemsAreCompleteForScope,
  analysisProviderItemsForScope,
  analysisProviderPageTarget,
  completeAnalysisProviderDiscovery,
  startAnalysisProviderDiscovery,
  type AnalysisProviderDiscoveryState
} from "../../../src/features/workspace/analysis-provider-discovery-state";
import {
  admittedAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "../../../src/features/workspace/analysis-provider-request-scope";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { selectionTarget } from "../../../src/features/workspace/selection-target";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testAnalysisProviderListCursor } from "../helpers/list-cursor-token";
import {
  analysisKindRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";

const PROJECT_SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;
const KIND = analysisKindRef("predict");
const SCOPE = { ...PROJECT_SCOPE, analysisKindRef: KIND } satisfies AnalysisProviderRequestScope;

function provider(ref: string, name = ref): AnalysisProviderListItem {
  return {
    providerRef: providerRef(ref),
    displayName: name,
    providerDescription: "Provider description",
    offeringDescription: "Offering description",
    lastHelloAt: "2026-07-30T09:00:00Z"
  };
}

function success(
  providers: readonly AnalysisProviderListItem[],
  nextCursor: ReturnType<typeof testAnalysisProviderListCursor> | null = null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: {
      providers,
      nextCursor
    }
  };
}

describe("analysis-provider discovery state", () => {
  it("derives scope only from the current admitted AnalysisKind selection", () => {
    const selection = selectionTarget(PROJECT_SCOPE, KIND);
    expect(admittedAnalysisProviderRequestScope(
      PROJECT_SCOPE,
      selection
    )).toEqual(SCOPE);
    expect(admittedAnalysisProviderRequestScope(
      PROJECT_SCOPE,
      selectionTarget(PROJECT_SCOPE, null)
    )).toBeUndefined();
    for (const drift of [
      { apiOrigin: "https://other.example.test" },
      { credentialRevision: 2 },
      { principalRef: principalRef("principal:other") },
      { projectRef: projectRef("project:other") }
    ]) {
      expect(admittedAnalysisProviderRequestScope(
        PROJECT_SCOPE,
        selectionTarget({ ...PROJECT_SCOPE, ...drift }, KIND)
      )).toBeUndefined();
    }
  });

  it("starts only from an explicit read target and replaces evidence on refresh", () => {
    const oldCursor = testAnalysisProviderListCursor("b2xk");
    const previous: AnalysisProviderDiscoveryState = {
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [provider("provider:old")],
      cursorHistory: [oldCursor],
      nextCursor: null
    };
    const started = startAnalysisProviderDiscovery(
      previous,
      SCOPE,
      refreshTarget(SCOPE)
    )!;
    expect(started.state).toMatchObject({
      status: "running",
      providers: [{ providerRef: "provider:old" }],
      cursorHistory: [],
      retainedCompleteProviders: true
    });
    const failedRefresh = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      { status: "network-error", message: "Request failed." }
    )!;
    expect(analysisProviderItemsAreCompleteForScope(
      failedRefresh.state,
      SCOPE
    )).toBe(true);
    const update = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      success([provider("provider:one")])
    )!;
    expect(update.state).toMatchObject({
      status: "success",
      providers: [{ providerRef: "provider:one" }],
      cursorHistory: []
    });
    expect(analysisProviderItemsForScope(update.state, SCOPE)).toEqual(
      update.state.status === "success" ? update.state.providers : []
    );
    expect(analysisProviderItemsAreCompleteForScope(update.state, SCOPE)).toBe(true);
    for (const drifted of [
      { ...SCOPE, apiOrigin: "https://other.example.test" },
      { ...SCOPE, credentialRevision: 2 },
      { ...SCOPE, principalRef: principalRef("principal:other") },
      { ...SCOPE, projectRef: projectRef("project:other") },
      { ...SCOPE, analysisKindRef: analysisKindRef("other") }
    ]) {
      expect(analysisProviderItemsForScope(update.state, drifted)).toEqual([]);
      expect(analysisProviderItemsAreCompleteForScope(
        update.state,
        drifted
      )).toBe(false);
    }
  });

  it("appends unseen providers and advances the continuation lineage", () => {
    const cursor = testAnalysisProviderListCursor("bmV4dA");
    const next = testAnalysisProviderListCursor("bW9yZQ");
    const state: AnalysisProviderDiscoveryState = {
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [provider("provider:one", "Original")],
      cursorHistory: [],
      nextCursor: cursor
    };
    const target = analysisProviderPageTarget(state)!;
    const started = startAnalysisProviderDiscovery(state, SCOPE, target)!;
    const update = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      success([
        provider("provider:one", "Changed"),
        provider("provider:two")
      ], next)
    )!;
    expect(update.state).toMatchObject({
      status: "success",
      providers: [
        { providerRef: "provider:one", displayName: "Original" },
        { providerRef: "provider:two" }
      ],
      cursorHistory: [cursor],
      nextCursor: next
    });
    expect(analysisProviderItemsAreCompleteForScope(update.state, SCOPE)).toBe(false);
  });

  it("retains continuation evidence and retry authority on failure", () => {
    const cursor = testAnalysisProviderListCursor("bmV4dA");
    const state: AnalysisProviderDiscoveryState = {
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [provider("provider:one")],
      cursorHistory: [],
      nextCursor: cursor
    };
    const started = startAnalysisProviderDiscovery(
      state,
      SCOPE,
      analysisProviderPageTarget(state)!
    )!;
    const update = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      { status: "network-error", message: "Request failed." }
    )!;
    expect(update.state).toMatchObject({
      status: "network-error",
      providers: [{ providerRef: "provider:one" }],
      retryCursor: cursor
    });
    expect(analysisProviderPageTarget(update.state)).toEqual(
      analysisProviderPageTarget(state)
    );
  });

  it("rejects a repeated cursor and late publication", () => {
    const first = testAnalysisProviderListCursor("Zmlyc3Q");
    const second = testAnalysisProviderListCursor("c2Vjb25k");
    const state: AnalysisProviderDiscoveryState = {
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [],
      cursorHistory: [first],
      nextCursor: second
    };
    const started = startAnalysisProviderDiscovery(
      state,
      SCOPE,
      analysisProviderPageTarget(state)!
    )!;
    const repeated = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      success([], first)
    )!;
    expect(repeated.state.status).toBe("malformed-success");
    expect(repeated.rejection?.cause).toBe("malformed-response");
    expect(completeAnalysisProviderDiscovery(
      started.state,
      { ...SCOPE, analysisKindRef: analysisKindRef("other") },
      started.attempt,
      success([])
    )).toBeUndefined();
    expect(completeAnalysisProviderDiscovery(
      repeated.state,
      SCOPE,
      started.attempt,
      success([])
    )).toBeUndefined();
  });

  it("makes an older same-scope refresh inert when a newer refresh starts", () => {
    const first = startAnalysisProviderDiscovery(
      { status: "idle" },
      SCOPE,
      refreshTarget(SCOPE)
    )!;
    const second = startAnalysisProviderDiscovery(
      first.state,
      SCOPE,
      refreshTarget(SCOPE)
    )!;
    expect(completeAnalysisProviderDiscovery(
      second.state,
      SCOPE,
      first.attempt,
      success([provider("provider:old")])
    )).toBeUndefined();
    expect(completeAnalysisProviderDiscovery(
      second.state,
      SCOPE,
      second.attempt,
      success([provider("provider:new")])
    )?.state).toMatchObject({
      status: "success",
      providers: [{ providerRef: "provider:new" }]
    });
  });

  it("does not publish a continuation while running or after the last page", () => {
    const cursor = testAnalysisProviderListCursor("bmV4dA");
    const state: AnalysisProviderDiscoveryState = {
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [],
      cursorHistory: [],
      nextCursor: cursor
    };
    const started = startAnalysisProviderDiscovery(
      state,
      SCOPE,
      analysisProviderPageTarget(state)!
    )!;
    expect(analysisProviderPageTarget(started.state)).toBeUndefined();
    const completed = completeAnalysisProviderDiscovery(
      started.state,
      SCOPE,
      started.attempt,
      success([])
    )!;
    expect(analysisProviderPageTarget(completed.state)).toBeUndefined();
  });
});
