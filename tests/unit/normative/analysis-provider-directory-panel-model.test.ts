import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import type { AnalysisProviderDiscoveryState } from "../../../src/features/workspace/analysis-provider-discovery-state";
import type { AnalysisProviderRequestScope } from "../../../src/features/workspace/analysis-provider-request-scope";
import { analysisProviderDirectoryPanelModel } from "../../../src/features/workspace/analysis-provider-directory-panel-model";
import {
  analysisKindRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import { testAnalysisProviderListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  analysisKindRef: analysisKindRef("predict")
} satisfies AnalysisProviderRequestScope;
const CURSOR = testAnalysisProviderListCursor("bmV4dA");
const PROVIDER: AnalysisProviderListItem = {
  providerRef: providerRef("provider:one"),
  displayName: "Provider One",
  providerDescription: "Primary provider",
  offeringDescription: "Prediction service",
  lastHelloAt: "2026-08-02T12:00:00Z"
};

function success(
  providers: readonly AnalysisProviderListItem[] = [],
  nextCursor: typeof CURSOR | null = null
): AnalysisProviderDiscoveryState {
  return {
    status: "success",
    httpStatus: 200,
    ...SCOPE,
    providers,
    cursorHistory: [],
    nextCursor
  };
}

describe("analysisProviderDirectoryPanelModel", () => {
  it("hides evidence without an exact current scope", () => {
    expect(analysisProviderDirectoryPanelModel({
      state: { status: "idle" },
      currentScope: undefined
    })).toEqual({
      context: {
        kind: "unavailable",
        message: "Choose a project and Analysis kind before loading providers."
      },
      lastRefreshedAt: null,
      action: { label: "Load providers", state: "disabled" },
      body: { kind: "hidden" }
    });
    expect(analysisProviderDirectoryPanelModel({
      state: success([PROVIDER]),
      currentScope: { ...SCOPE, credentialRevision: 3 }
    })).toMatchObject({
      context: {
        kind: "available",
        projectRef: SCOPE.projectRef,
        analysisKindRef: SCOPE.analysisKindRef
      },
      action: { label: "Load providers", state: "ready" },
      body: { kind: "hidden" }
    });
  });

  it("keeps refresh enabled while initial and refresh reads are running", () => {
    for (const providers of [[], [PROVIDER]]) {
      const model = analysisProviderDirectoryPanelModel({
        state: {
          status: "running",
          ...SCOPE,
          providers,
          cursorHistory: [],
          attempt: Object.freeze({ kind: "analysis-provider-discovery" })
        },
        currentScope: SCOPE
      });
      expect(model.action).toEqual({
        label: "Loading providers",
        state: "busy"
      });
      expect(model.body).toMatchObject({
        kind: "current",
        providers: providers.length === 0 ? [] : [{
          providerRef: PROVIDER.providerRef
        }]
      });
    }
  });

  it("distinguishes running continuation without disabling refresh", () => {
    const model = analysisProviderDirectoryPanelModel({
      state: {
        status: "running",
        ...SCOPE,
        providers: [PROVIDER],
        cursorHistory: [],
        loadingCursor: CURSOR,
        attempt: Object.freeze({ kind: "analysis-provider-discovery" })
      },
      currentScope: SCOPE
    });
    expect(model.action).toEqual({
      label: "Loading more providers",
      state: "ready"
    });
    expect(model.body).toMatchObject({
      kind: "current",
      continuationAvailable: false
    });
  });

  it("projects settled providers, labels, and continuation availability", () => {
    expect(analysisProviderDirectoryPanelModel({
      state: success([], null),
      currentScope: SCOPE
    })).toMatchObject({
      action: { label: "Refresh providers", state: "ready" },
      body: {
        kind: "current",
        failureMessage: null,
        providers: [],
        continuationAvailable: false
      }
    });
    expect(analysisProviderDirectoryPanelModel({
      state: success([PROVIDER], CURSOR),
      currentScope: SCOPE
    })).toMatchObject({
      body: {
        kind: "current",
        providers: [{
          providerRef: PROVIDER.providerRef,
          providerLabel: "Provider One (provider:one) -- Primary provider",
          offeringDescription: "Prediction service",
          lastHelloAt: PROVIDER.lastHelloAt
        }],
        continuationAvailable: true
      }
    });
  });

  it("preserves exact failure messages and retained providers", () => {
    expect(analysisProviderDirectoryPanelModel({
      state: {
        status: "problem",
        ...SCOPE,
        httpStatus: 503,
        title: "Unavailable",
        providers: [],
        cursorHistory: []
      },
      currentScope: SCOPE
    })).toMatchObject({
      body: {
        kind: "current",
        failureMessage: "Provider discovery failed (503): Unavailable",
        providers: []
      }
    });
    expect(analysisProviderDirectoryPanelModel({
      state: {
        status: "response-too-large",
        ...SCOPE,
        httpStatus: 413,
        message: "Too large",
        providers: [PROVIDER],
        cursorHistory: [],
        retryCursor: CURSOR
      },
      currentScope: SCOPE
    })).toMatchObject({
      body: {
        kind: "current",
        failureMessage: "Too large (413)",
        providers: [{ providerRef: PROVIDER.providerRef }],
        continuationAvailable: true
      }
    });
  });

  it("returns a deeply detached frozen graph", () => {
    const providers = [PROVIDER];
    const state = success(providers, CURSOR);
    const model = analysisProviderDirectoryPanelModel({
      state,
      currentScope: SCOPE
    });
    const sources = new Set<object>([state, providers, PROVIDER, SCOPE]);
    const forbidden = new Set([
      "scope",
      "target",
      "cursor",
      "cursorHistory",
      "loadingCursor",
      "nextCursor",
      "attempt",
      "apiOrigin",
      "credentialRevision",
      "principalRef"
    ]);
    const visit = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      expect(sources.has(value)).toBe(false);
      expect(Object.isFrozen(value)).toBe(true);
      for (const [key, nested] of Object.entries(value)) {
        expect(forbidden.has(key)).toBe(false);
        visit(nested);
      }
    };
    visit(model);
  });
});
